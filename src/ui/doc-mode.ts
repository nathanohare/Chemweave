// Document mode: pages of text to type into, with Word's ribbon, keys and styles, and the
// chemistry: structures drawn with the drawing tools sit in the text, captions number
// themselves, references follow them, formulas format themselves as they are typed, and the
// spelling check knows chemistry words. The panel on the right shows the paragraph's formatting,
// its style, the page and the figure picked, every value of which can be typed in.

import { focusWhenShown } from './focus-shown';
import { commandRun } from '../last-commands';
import { charBefore } from '../regex-behind';
import { SCALE_MOST, pictureScale } from '../document/picture-scale';
import { sameThumb } from '../io/picture-thumb';
import { samePath } from '../io/same-path';
import { cssEscape, tickMenuItems } from './escape';
import { buttonsFor, buttonFor } from './command-button';
import { dismissPopupMenu } from './popup-menu';
import { chargeNote } from '../text/charge-digits';
import { installFontGroups } from './font-group';
import { applyFormat } from '../text/format';
import { showContextMenu, type MenuItem } from './context-menu';
import { FIT_WIDTH_ICON, statusZoom, type StatusZoom } from './status-zoom';
import { Doc, type Contents, type ParaStyle, type Shape, type TabStop, type TextRun } from '../model';

import { flatten, geoDef, geoShapeStyle, insideOutline, shapeOutline } from '../design/geo';
import type { DocStyle } from '../style';
import type { Tab } from '../workspace';
import type { Measure } from '../text/layout';
import { askAltText } from './accessibility-pane';
import { keymap, chordOf, parseAction, type KeyContext } from '../editor/keymap';
import { NOTHING_TO_COPY } from '../editor/can-run';
import * as rt from '../richtext';
import { charLooks, type Move, type TextEditing } from '../text/editing';
import type { ObjectLook, TextLook } from '../format-painter';
import { BRUSH, IBEAM } from '../editor/cursors';
import { DEFAULT_TAB, offsetAt, placeAt, caretPos, selectionRects, wordAt } from '../text/layout';
import { turnAbout, type Rect, type Vec } from '../geom';
import { hasOwnText, htmlToRich, leftOutNote, markLeftOut, richToHtml, richToPlain, type LeftOutCounts } from '../text/html';
import { pageOf } from '../text/html-classes';
import { withoutCommentMarks } from '../document/comments';
import { checkedOwn, type OwnBox, type OwnCopy } from '../document/own-clip';
import { isStructureText, pastedTable, rowsLeftOutNote, tableHtml, tableTsv } from '../io/table-clip';
import { afterTyping, finishTyped, FORMAT_TYPE, leaveAsWritten, leftAsWritten, typingPrefs, setTypingPrefs } from '../text/typing';
import { findIssues, ISSUE_KINDS, type ChemCheckRules, type FixEdit, type Issue } from '../text/chemtext';
import { documentSlips, formatRules, slipIgnored, slipTypeShown, SPELLING, type Slip } from '../warnings/text';
import type { WarningPlace } from '../warnings/control';
import { loadSpeller, SPELLER_RETRY_MS, type Speller } from '../text/spelling';
import { BULLET_LIBRARY, LIST_SCHEMES, NO_LIST, carriedPara, cleanPara, fitParas, indentPatch, marksOf, numberedAsShown, numberedListRange, paraAt, paraCount, paraRange, parasToPaste, splitParagraphs } from '../text/paragraphs';
import { DocView, ACTUAL, HIDE_SPACE_CURSOR, SHOW_SPACE_CURSOR, type Overlay } from './doc-view';
import {
  PRINT_VIEW, VIEW_NAMES as VIEW_LABEL, canFold, changeLevel, withHeadings, continuous, firstLineOf, foldHeadings, hiddenParas, lastLineOf, levelsOf, moveParas, newOutline, outlineLevel, shiftFolds, subtreeEnd, toggleFold,
  type DocViewKind, type OutlineOp, type OutlineState, type ScreenView,
} from '../document/doc-views';
import { DocPanel, parseLength, showLength, type DocBoxKey } from './doc-panel';
import { inchesShown, inchesText, lengthUnit } from './length-unit';
import { fieldLength } from './para-rows';
import { editTabs } from './tabs-dialog';
import { FontBox } from './font-box';
import { closeHighlightMenu, FIRST_HIGHLIGHT, showHighlightMenu } from './highlight-menu';
import { NO_TEXT_IN_DRAWING, pasteLacksText } from '../io/clipboard';
import { DocFind } from './doc-find';
import { searchDocument } from '../document/navigation';
import { textsUnder } from '../document/text-under';
import type { NavHit } from '../document/navigation';
import { changeCells, flatText, type OwnText, type CellPlace, type TextPlace } from '../document/flat-text';
import { askLink, followLink, linkMenuLines, linkTip } from './links-ui';
import { DocSiPanel, DocSiUI, whyNotInHeader, type SiAccess } from './doc-si';
import { paintCanRun } from './can-run';
import { bookmarkName, linkAtPoint, onText, shownLinkAt, linkSpans } from '../links';
import { compareMessage, compareTitle, titlesKeptMessage } from '../document/compare-names';
import { addBookmark, bareMarks, bookmarkInner, bookmarkPara, bookmarksOf, docPlaces, ownEntries, pastedInnerMarks, pastedMarks, placeLink, placeName, removeBookmark, takenParas, withoutTaken } from '../document/bookmarks';
import { DocComments } from './doc-comments';
import { Ruler, docRulerPrefs, rulerGeometryOf, type RulerGeometry } from './ruler';
import { StylesPane } from './styles-pane';
import { TOF_NAMES, tocEntries, tofEntries } from '../document/toc';
import { cellsText, countText, documentText, rangeText, rangesText } from '../document/word-count';
import { changeName, changesIn, countChanges, decide, decideEverywhere, goneInView, keepDeleted, noteCopied, noteCut, ownHeads, parseRev, proofedPlace, shownOnly, proofedRuns, readsAs, reviewAuthor, reviewers, setTrackFormatting, trackFormattingIn, trackingFormatting, type MarkupView, type ReviewView } from '../document/revisions';
import { highlightUnder } from '../document/ink-highlight';
import { PageInk, type InkPens } from './page-ink';
import { drawThings, type InkThing } from '../ai/ink-draw';
import { addInk, byPage, drawingsForInk, inkObjectLine, inkObjectLook, inkOnPages, isInkObject, moveInk, ontoPage, recolorInk, removeInk, type WithCaret } from '../document/ink-objects';
import { lineNear } from '../design/ink';
import { PROTECT_REFUSED } from '../document/protect';
import { combineDocuments, compareDocuments } from '../document/compare';
import { ask } from './ask';
import { askReviewName } from './review-name';
import { askEquation } from './equation-dialog';
import { askStructureFromName } from './structure-from-name';
import { chooseReferences } from './references-dialog';
import { citeRefs } from '../document/live-cites';
import { citeSuper, formatOf, refsAsHere, shownTextFor } from '../document/references';
import { breakBeside, numbersLeft, replaceInCells, runZotero, type ZoteroCommand, type ZoteroHost, type ZoteroPost } from '../document/zotero-live';
import { choose } from './keep-ui';
import { croppedPixels, dataUrl, fromDataUrl, imageSize, turnedPixels, turnedSize } from '../render/images';
import { fxSrcAsync, showsFx } from '../render/picture-fx';
import { CompareCard } from './doc-compare-card';
import { canMakeEditable, drawingStyleOf, figureFor, isConvertedFigure, keptPicture, madeFrom, makeEditable as makeEditablePicture, measurePicture, pictureBack, readPicture, restyle, withLook, type Made, type MakeEditableHost } from './doc-make-editable';
import { openConvertFigureWindow } from './convert-figure-dialog';
import { traceImage } from './trace';
import { OriginalNotes } from './doc-original-notes';
import { openMakeEditableWindow } from './make-editable-dialog';
import type { StyleChoice } from '../recognise/editable';
import { boxTextTop, movedLayout, docCellAlign, floatTop, shownSize, type DocLayout, type PlacedObject } from '../document/doc-layout';
import { openChartPane, chartPoints } from './chart-editor';
import { checkChartPaneNow, flushChartPaneNow, reloadChartPaneNow } from './chart-pane-hub';
import { aspectCrop, pictureFormat } from './picture-dialog';
import { loadImage } from '../render/images';
import { pictureShapesWith } from '../render/picture-fx';
import { titleCase } from './side-sections';
import { BRIGHTNESS_STEPS, CONTRAST_STEPS, CROP_ASPECTS, RECOLOR_PRESETS, SHARPEN_STEPS, TRANSPARENCY_STEPS, pct, withFx } from '../document/picture-presets';
import type { PictureFx } from '../model';
import { chemdrawCdx, embedFile, fileInside, isChemDraw, objectKind, withFile } from '../io/ole-object';
import { ObjectNotes } from '../io/chemdraw-object';
import { showsContents, type ObjectPicture } from '../render/object-picture';
import { newChartBox, sizedBox, withoutBook } from '../sheet/chart-box';
import { chartBoxPng, chartPictureAs } from '../render/chart-box-paint';
import { figures, type DocFile } from '../document/doc-file';
import { fitted } from './pasted-cell-drawings';
import { cellsForDocument } from '../document/pasted-cells';
import { outgrownFrame } from '../document/figures';
import { docObjectLook, withObjectLook } from '../document/object-look';
import type { TableData } from '../model';
import {
  widenForMerged, canMerge, coveringCell, deleteColumn, deleteRow, emptyTable, evenColumns, fillColumns, nearestSide, shadeCells, valignCells, insertColumn, keepWidth, tableFromCells, insertRow, isCovered, mergeDown, mergeRight, nextCell, rowSpanOf, setColumnAlign, setColumnWidth, setPart, splitCell, spanOf,
} from '../table';
import { CELL_PAD, PaintDrag, cellMargins, type CellBlock } from '../document/table-styles';
import { blockOf, canMergeBlock, mergeBlock } from '../document/table-convert';
import { DocTablesUI, LOOK_OPTIONS, penControlsIn, showPen, wirePen, type PenControls } from './doc-tables-ui';
import { DocNav } from './doc-nav';
import { DocInsertUI } from './doc-insert-ui';
import { DocParagraphUI } from './doc-paragraph-ui';
import { DocArrangeUI } from './doc-arrange-ui';
import { BOX_PAD, defaultTabOf, drawingOwnSize, type DocDesign, type SiLink } from '../document/document';
import { setParaSpacing, setStyleSet, setTheme, setThemeColors, setThemeFonts, PARA_SPACINGS, STYLE_SETS, THEMES, THEME_COLORS, THEME_FONTS } from '../document/themes';
import { groupOf, inLine, inTurned, sameStack, staysInLine, turnOf, unaligned, withFloats } from '../document/arrange';
import { PLACE_MARGIN, type InPlace } from './in-place';
import { blockCells, blockTable, joinTexts, partTexts } from '../document/cell-block';
import { FigureOffer } from './doc-figure-offer';
import { columnEdgeAt, columnReach, withEdgeMoved, type ColumnEdge } from './doc-columns';
import { DocProofingUI } from './doc-proofing-ui';
import { DEFAULT_ZONE } from '../text/hyphenate';
import { insertTitledBlock } from '../document/insert-block';
import { HF_KEYS, HF_PRESETS, hfKeyFor, hfOnPage, hfPresetPicture, insertInZone, kindOf, plainHf, plainLook, zonesAsBody, type HfPreset } from '../document/hf-bodies';
import { SEQ_HIDDEN_TEXT, pageNumberAs, type FieldCode } from '../document/fields';
import { docPagePrefs } from './mode-prefs';
import { popupMenu } from './sheet-view';
import { wordPasteChoices } from './paste-options';
import { fillListPickers } from './list-pickers';
import type { BorderChoice } from '../document/para-borders';
import { coverParas, type QuickPart } from '../document/quick-parts';
import { registerGalleryPics } from './select-gallery';
import { coverPic } from './cover-thumbs';
import { COVER_ACCENTS } from './doc-insert-ui';
import { GO_TO_KINDS, goToOffset, similarRanges, type GoToKind } from '../document/goto';
import { DocIndexUI } from './doc-index-ui';
import { shownFigure } from '../document/shown-figure';
import { lookOfTable } from '../document/table-styles';
import type { TableLook } from '../model';
import { BREAK_NAMES, changeSection, differentFirstPage, firstPageOf, hasOddEven, newBreak, pageNumText, sectionAt, sectionsOf, setOddEven, type Section, type SectionPatch } from '../document/sections';
import { dragPress } from './drag-press';
import {
  type HfKey, A4, COMPOUND, INCH, LETTER, OBJECT_CHAR, CAPTION_NAMES, END_FORMAT, FOOT_FORMAT, captionRuns, noteLabel, noteStyle, nextObjectId, pastedObjects, objectRun, equationRun, objectsInText, runStyleOf, setParaStyle, styleOf, wholeLines, fieldTexts, compoundStandIns, savedFieldTexts, flatRuns, objectOffsets, usedObjects, inlineMove,
  floatOf, withFloat, lookExtent, lookOf, boxHolding, cellHolding, inBoxOrNote, innerObjects, emptyContents, traceOf, type TraceLook,
  WATERMARKS, applyCharStyle, charStylesOf, clearBoxPara, clearCharStyle, clearFormatting, defaultPageBorder, defaultWatermark, samePageBorder, pageRefusal, deleteStyle, changeCharStyle, newCharStyle, newParaStyle, withStyle,
  type CharStyle, type PageBorder, type Watermark,
  type BreakKind, type DocObject, type DocText, type HeaderFooter, type Embedded, type FigureFrame, type FigureLook, type Float, type LineNumbers, type NoteFormat, type NumberPlace, type PageNumFormat, type PageSetup, type WrapKind,
} from '../document/document';
import { trimEndNewlines } from '../text/space-runs';
import { maxOf, minOf, pushAll } from '../io/min-max';
import { hashLong } from '../long-hash';

export interface DocModeHost {
  flash(msg: string, ms?: number): void;
  /** The Draw tab's pens. */
  ink?: InkPens;
  /** SI projects, for manuscripts linked to their SI (the desktop app). */
  si?(): SiAccess | null;
  /** An SI compound's structure as an SVG picture (for the Linked SI panel). */
  siPicture?(link: SiLink, key: string): Promise<string | null>;
  /** Show the side panel if it is closed (the Linked SI panel is in it). */
  revealSide?(): void;
  /** A key the document doesn't use itself (menu commands). True when it did something. */
  key(e: KeyboardEvent): boolean;
  /** One of the app's commands (a ribbon button the document doesn't run itself). */
  command(name: string): boolean;
  /** The document changed (for the unsaved mark on its tab). */
  changed(): void;
  /** The document of a tab that isn't showing changed. */
  changedBehind?(tab: Tab): void;
  /** Settings ▸ Preferences: offer to make structures figures when a document opens (true unless turned off). */
  offerFigures?(): boolean;
  /** Open the drawing tools on a drawing (null to draw a new one); `done` gets it, or null when cancelled. */
  editDrawing(contents: Contents | null, title: string, done: (c: Contents | null) => void): void;
  /** Draw a structure in place on its page (the pages follow the drawing tools' zoom and scrolling); `done` as for editDrawing. */
  editInPlace?(contents: Contents, place: InPlace, done: (c: Contents | null) => void): void;
  /** The diagram window (Insert > Diagram) on a figure's diagram, or for a new one (null); resolves to the drawing, or null when cancelled. */
  editDiagram?(contents: Contents | null): Promise<Contents | null>;
  /** Put a drawing on the clipboard, for ChemDraw and Word. */
  copyDrawing(contents: Contents, style: DocStyle): Promise<string>;
  /** copyDrawing, also saying whether the system clipboard took it (a browser may refuse): Cut deletes the figure only then. */
  copyDrawingTold?(contents: Contents, style: DocStyle): Promise<{ message: string; onClipboard: boolean }>;
  /** Something other than a drawing was copied (so a paste elsewhere doesn't fall back on an old drawing). */
  copiedOther?(): void;
  /** Put a picture (its image's URL) on the clipboard as a picture, for other programs and modes: only the part a crop leaves, turned and flipped as shown. */
  copyPicture?(src: string, crop?: { l: number; t: number; r: number; b: number }, turn?: { rot: number; flipH: boolean; flipV: boolean } | null, shown?: { w: number; h: number }, /** Told the size in pixels of the PNG put on the clipboard, and its thumbnail. */ sized?: (px: { w: number; h: number; thumbs?: number[][] | null }) => void): Promise<string>;
  /** The thumbnail of a pasted picture (pictureThumb in io/picture-thumb.ts), to tell it from the picture copied here when both are the same size. */
  pastedThumb?(bytes: Uint8Array, mime: string): Promise<number[] | null>;
  /** The number of the last drawing put on the clipboard (see DocPaste.own). */
  lastCopyStamp?(): number;
  /** What a paste brings: a drawing (from ChemDraw or a drawing here), a picture, or text. */
  /** `html`: also the clipboard's HTML where the browser gives it (asked only when it is needed: some browsers ask the person). */
  readPaste(e: ClipboardEvent | null, html?: boolean): Promise<DocPaste>;
  /** A drawing copied here that the browser would not put on the clipboard is what Paste gives (readPaste gives it), not the older copy still there. */
  copyRefused?(): boolean;
  /** A name or SMILES as a drawing. */
  toStructure(text: string, style: DocStyle): Promise<{ contents: Contents; notes: string[] } | { error: string }>;
  /** Choose a picture file. */
  pickPicture(): Promise<{ bytes: Uint8Array; mime: string; name: string } | null>;
  /** Reading pictures of structures (Make Editable). */
  structureReader?: MakeEditableHost;
  /** Choose any file, to put in as an object (Insert > Document > Object). */
  pickObjectFile?(): Promise<{ name: string; bytes: Uint8Array } | null>;
  /** The picture a file put in as an object shows: its contents where they can be shown, else its icon. */
  objectPicture?(name: string, bytes: Uint8Array, icon: boolean): Promise<ObjectPicture>;
  /**
   * Open an object's file in its own program (the desktop app; a browser saves it instead).
   * `changed` gets the file each time it is saved there. Resolves to a message when it can't.
   */
  openObjectFile?(file: { name: string; bytes: Uint8Array }, changed: (bytes: Uint8Array) => unknown): Promise<string | null>;
  /** A ChemDraw drawing (CDX data) as a drawing in the document's style, with its own width in points; null when it can't be read. */
  chemdrawDrawing?(cdx: Uint8Array, style: DocStyle): { contents: Contents; w: number; notes?: ObjectNotes } | null;
  /** Another program's object copied to the clipboard (Excel cells, for one), with its picture (the Windows app). */
  clipboardObject?(): Promise<{ embed: Embedded; picture: { bytes: Uint8Array; mime: string } | null } | null>;
  /** Before drawings from elsewhere go in, taking the place of the figures `replaced`: whether their compound labels are free, or the person goes on all the same. */
  labelsAllow?(contents: Contents[], what: 'pasted' | 'inserted', replaced: ReadonlySet<number>): Promise<boolean>;
  /** An empty ACS-style table as a drawing. */
  newTable(rows: number, cols: number, style: DocStyle): Contents;
  /** Choose a BibTeX or RIS file and read its text (References > Manage References > Import). */
  pickReferenceFile(): Promise<{ name: string; text: string } | null>;
  /** The References window (every open file's references), on this document's group. */
  openReferences(): Promise<void>;
  /** Zotero's citing endpoints on this computer (the desktop app; a browser can't reach Zotero). */
  zoteroPost?: ZoteroPost;
  /** Bring the app's window to the front (Zotero asks when its citation window closes). */
  activateWindow?(): void;
  /** The person chose a reference style for new documents (save settings). */
  preferredChanged?(): void;
  /** The name put on tracked changes was changed (save settings). */
  reviewNameChanged?(): void;
  /** The documents open in tabs, by name (Review > Compare offers them). */
  /** The documents open in tabs: `name` as the tab shows it (with its window's number), `file` the file's own name. */
  openDocuments?(): { name: string; file?: string; t: DocText }[];
  /** Choose a document file (Word, RTF, OpenDocument or old Word) and read it (not opened in a tab); what the reader had to say about it comes with it. */
  pickDocument?(): Promise<{ name: string; t: DocText; warnings?: string[] } | null>;
  /** Show a document made here (Compare's result) in a new tab, unsaved. */
  showDocument?(t: DocText, name: string): void;
  /** The person's saved Quick Parts (Insert > Quick Parts), and saving them with the settings. */
  quickParts?(): QuickPart[];
  setQuickParts?(list: QuickPart[]): void;
  /** Design > Set as Default: the look new documents start with (kept in the settings). */
  setNewDesign?(d: DocDesign | null): void;
  measure: Measure;
}

export interface DocPaste {
  drawing?: Contents;
  /** What the paste says about the drawing (a ChemDraw copy's element lists, read as plain labels or atoms). */
  drawingNote?: string;
  /** The drawing is the last one copied here, read back: that copy's number (see DocHost.lastCopyStamp). */
  own?: number;
  picture?: { bytes: Uint8Array; mime: string; /** The size in points it was copied at here. */ size?: { w: number; h: number } };
  html?: string;
  /** The HTML asked for (readPaste's `html`) where a paste of text otherwise has none: to know this window's own copy by its mark, not to paste. */
  mark?: string;
  text?: string;
}

/**
 * What the fields copied in a box show: as numbered in the document's text, in the markup view shown
 * (`gone`), and those not in it (a header's or footer's title) as the copied text shows them; a header's or footer's page number
 * as on the page it is typed in on.
 */
function copiedFieldTexts(f: DocFile, runs: TextRun[]): Map<number, string> {
  const { t, gone } = f, { pages, count } = f.pagesForFields();
  const all = savedFieldTexts(t, pages, count, gone);
  if (runs.some((r) => r.obj !== undefined && !all.has(r.obj))) for (const [k, v] of fieldTexts({ ...t, runs }, pages, count)) if (!all.has(k)) all.set(k, v);
  const at = f.box?.hf, page = at && f.layout().pages[at.page];
  if (page) for (const r of runs) { const o = r.obj !== undefined ? t.objects[r.obj] : undefined; if (o?.kind === 'field' && o.code === 'page') all.set(r.obj!, pageNumberAs(o, page.num ?? page.number)); }
  // (a caption number shown as nothing is nothing in a copy, not an invisible character)
  for (const [id, text] of all) if (text === SEQ_HIDDEN_TEXT) all.set(id, '');
  return all;
}

/** Paragraphs read from a copy's HTML with the bookmarks, index entries and marked citations they had where they were copied (`from`); a header or footer has bookmarks only, as its text is in no index. */
function marksBrought(paras: ParaStyle[], from: ParaStyle[], kind: OwnBox | null): ParaStyle[] {
  if (Math.abs(paras.length - from.length) > 1) return paras;
  return paras.map((p, i) => {
    const { marks, xe, ta } = from[i] ?? {};
    return marks || (kind !== 'hf' && (xe || ta)) ? { ...p, ...(marks ? { marks } : {}), ...(kind !== 'hf' && xe ? { xe } : {}), ...(kind !== 'hf' && ta ? { ta } : {}) } : p;
  });
}

/** The attribute that marks the HTML of a copy made in a header, note or text box as this window's copy (see clip.stamp). */
const OWN_STAMP = 'data-chemweave-copy';

/** Two clicks this close together are a double-click (Windows' own setting is 500 ms out of the box). */
const DOUBLE_CLICK_MS = 500;

/** How long after the last change the views without pages bring their printed page numbers up to date (it lays the pages out). */
const NUMBERS_MS = 700;
/** The rectangle two corners make. */
const rectOf = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({ x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) });
const SELECTION_SQUIGGLE = '#e0302f';
const FORMATTING = '#2f6fdf';
/** A figure's edges while its structures are drawn in place. */
const FIGURE_EDGE = '#7f8fae';
/** Words ignored with "Ignore" while the program is open (lower case). */
const ignored = leftAsWritten;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Commands that, in a text box, work on its text (others leave the box first), or say there why they can't (a footnote). */
const BOX_COMMANDS = /^(format-painter$|thesaurus$|(insert|remove|open)-link$|insert-symbol$|doc-(align-|justify|bold|italic|underline|strike|small-caps|all-caps|sub|sup|formula|stereo-italic|raise-charges|highlight|bullets|numbering|indent|outdent)|bulletlib-|multilevel-|case-|change-case$|clear-(char-)?formatting$|line-|font-|select-all$|undo$|redo$|zoom-|copy$|cut$|paste$|delete$|box-|find$|replace$|wrap-|para-tabs$|para-border-last$|border-|borders-shading$|shading-none$|word-count$|insert-(footnote|endnote)$|(accept|reject)-change$|(next|prev)-change$)/;

/**
 * The Header & Footer tab's commands, run while a header or footer is typed into: they work on
 * that header (Previous, Next, Link to Previous, Different First Page…), so it isn't left first.
 * (Close leaves it as any other command does, the window staying put; Picture… changes the
 * section's header straight away, so the one typed into is finished first.)
 */
const HF_COMMANDS = /^(hf-(?!picture$|close$)|numbers-|page-number-format$)/;

/** Commands that, with table cells chosen by dragging across them, change the text of every one of them. */
const BLOCK_COMMANDS = /^(doc-(align-|justify$|bold$|italic$|underline$|strike$|small-caps$|all-caps$|sub$|sup$|formula$|stereo-italic$|raise-charges$|highlight$|bullets$|numbering$|indent$|outdent$)|case-|change-case$|clear-(char-)?formatting$|line-|font-(bigger|smaller)$|border-|para-border-last$|bulletlib-|multilevel-)/;

/** Keys that neither type nor move the caret: cells dragged across stay chosen. */
const KEEPS_CELLS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock']);

/** Commands that, in a table cell, work there too (others leave the cell first). */
/** Said when changes were decided and some citations still show Zotero's numbers from before. */
const REFRESH_NUMBERS = 'Some citation numbers from Zotero may be out of date. To update them, use References ▸ Zotero ▸ Refresh.';
const CELL_COMMANDS = /^(table-|tbl-|insert-table$|insert-date$|insert-field$|doc-property$|insert-equation$|edit-equation$|insert-structure$|structure-from-name-doc$|name-to-structure$|insert-picture$|insert-object$|paste-object$|edit-figure$|compound-number$|cross-reference$|insert-citation$|zotero-cite$|insert-form-|mark-entry$|mark-citation$|spelling-grammar$|para-sort$)/;

/**
 * Commands that put a number, field, reference or citation into the text, and what they put there:
 * a table cell takes any of them, a text box or note what BOX_TAKES says (in a header, a field; the
 * others leave it first).
 */
const TEXT_INSERTS = new Map([['insert-equation', 'math'], ['edit-equation', 'math'], ['compound-number', 'seq'], ['si-compound', 'seq'], ['cross-reference', 'ref'], ['insert-citation', 'cite'], ['si-reference', 'si'], ['insert-field', 'field'], ['doc-property', 'field'], ['insert-date', 'field']]);

/** Commands that work on the marks of the paragraph typed in, in a table cell, a text box or a note (not a header or footer, whose marks are not listed). */
const MARK_COMMANDS = /^mark-(entry|citation)$/;

/** Commands on the whole document that ask first, after which typing goes on where it was (DocSiUI.update puts the text typed into in step). */
const STAY_COMMANDS = /^si-(link|update|check|renumber)$/;

/** Commands on the structure or picture picked, which work on one picked in a table cell, text box, note or header too (others leave it first). */
const PICKED_COMMANDS = /^(make-editable(-|$)|revert-to-picture$|compare-original$|convert-to-figure$|trace-original$|make-figure$|figure-fit$|remove-figure$|alt-text$|edit-figure$|edit-chart$|open-object$|picture-format$|pic-(remove-bg|reset)$)/;

/** A new table's look: Word's grid, the ACS rules in the text, or the ACS table drawn as a figure. */
export const TABLE_KINDS: [string, string][] = [
  ['grid', 'Plain table (grid lines, as in Word)'],
  ['acs', 'ACS table in the text (rules above, under the headings and at the bottom)'],
  ['none', 'No lines'],
  ['drawing', 'ACS table as a drawing (edited in the drawing tools)'],
];

/** Word's Wrap Text choices. */
export const WRAPS: [WrapKind | 'inline', string, string][] = [
  ['inline', 'In Line with Text', 'In the line, moving with the text as a letter does'],
  ['square', 'Square', 'On the page, with text down its wider side'],
  ['topBottom', 'Top and Bottom', 'On the page, with text above and below it only'],
  ['behind', 'Behind Text', 'On the page, under the text'],
  ['front', 'In Front of Text', 'On the page, over the text'],
];

const lookExtentOf = (o: DocObject) => lookExtent(lookOf(o));
/** A floating figure's box (its frame and shadow included) from its top left corner, in the layout's coordinates; `unseen` for one not shown. */
interface FloatBoxAt { id: number; x: number; y: number; unseen?: boolean; /** The page it is on (its top may reach above it). */ page?: number }

/** A turned floating figure whose handle is dragged: how it floated, its turn (degrees clockwise) and its size then. */
interface Turned { float: Float; rot: number; w: number; h: number }

/** Where floating figures' boxes are on the pages (for one hidden in the Selection Pane, where it would be). */
const boxesOf = (f: DocFile, ids: number[]): FloatBoxAt[] => ids.flatMap((id): FloatBoxAt[] => {
  const lay = f.layout();
  const o = lay.objects.find((x) => x.id === id);
  const [l, t] = lookExtentOf(f.t.objects[id]);
  if (o) return [{ id, x: o.x - l, y: o.y - t, page: o.page }];
  const fl = floatOf(f.t.objects[id]), at = objectOffsets(f.t.runs).get(id);
  const top = at !== undefined ? floatTop(lay, paraAt(f.ed.text, at), id) : undefined;
  const pg = top && lay.pages[top.page];
  if (!fl || !pg) return [];
  const y = fl.yFrom === 'page' ? pg.top : fl.yFrom === 'margin' ? pg.top + pg.setup.top : top.y;
  const x = unaligned(fl, boxWidth(f.t.objects[id], lay.sizes.get(id)?.w ?? 0), pg.setup).x;
  return [{ id, x: pg.x + (fl.xFrom === 'page' ? 0 : pg.setup.left) + x, y: y + fl.y, unseen: true, page: top.page }];
});

/** The page a point is on (the one above, between two pages). */
const pageAtY = (lay: DocLayout, y: number): number => lay.pages.reduce((at, p, i) => (p.top <= y ? i : at), 0);

/** The page a figure's box is on. */
const pageOfBox = (lay: DocLayout, b: FloatBoxAt): number => b.page ?? pageAtY(lay, b.y);
/** A figure's box at the same place on another page (as it is when it is on that page, or on one that isn't there). */
const boxOnPage = (lay: DocLayout, b: FloatBoxAt, page: number): FloatBoxAt => {
  const own = pageOfBox(lay, b), from = lay.pages[own], to = lay.pages[page];
  return own === page || !from || !to ? b : { ...b, x: b.x - from.x + to.x, y: b.y - from.top + to.top, page };
};

/** A figure's width with its frame and shadow, as it is lined up in the margins (the layout's). */
const boxWidth = (o: DocObject | undefined, w: number): number => { const [l, , r] = lookExtent(lookOf(o)); return w + l + r; };

/** A document tab's place while another tab shows: zoom and scroll, its view (View > Views), and the split pane's. */
interface DocPlace {
  zoom: number;
  top: number;
  left: number;
  screen?: ScreenView;
  perRow?: number;
  sideways?: boolean;
  split?: { zoom: number; top: number; left: number };
  /** Read Mode: the page being read (the scroll above is the reading layout's, not the normal one's). */
  readPage?: number;
}

/** The view commands: View > Views. */
const VIEW_COMMANDS: Record<string, DocViewKind> = {
  'view-print': 'print', 'view-read': 'read', 'view-web': 'web', 'view-outline': 'outline', 'view-draft': 'draft',
};

/** Our own copy of document text, figures and all, for pasting back into a document. */
const OWN_KIND = 'chem-illustrator-document';

/** Said when Paste finds nothing a document takes. */
const NOTHING_TO_PASTE = 'There is nothing to paste here.';

/** The commands that set a paragraph's style or level, or fold a heading: for the document's own text. */
const STYLE_COMMANDS = /^(style-(id:|normal$|title$|h\d$|caption$)|outline-(promote|demote|heading1|body|up|down|expand|collapse)$)/;
const SORT_IN_BOX = 'Sort is for the text of the document and its tables: click there first (not inside a text box, note, header or footer)';
const LINES_IN_BOX = 'Line numbers and hyphenation are for the text of the document: click it first (not inside a table cell, text box, note, header or footer)';
const STYLE_IN_BOX = 'Styles and levels are for the text of the document: click it first (not inside a table cell, text box or note)';

/** Where an offset in a text is once numbers typed in it were made fields (one character each, however many digits). */
export function sameOffset(old: string, now: string, at: number): number {
  let j = 0;
  for (let i = 0; i < at; j++) {
    if (old[i] === now[j]) i++;
    else if (now[j] === OBJECT_CHAR && /\d/.test(old[i])) while (i < at && /\d/.test(old[i])) i++;
    else return Math.min(at, now.length);
  }
  return j;
}

/**
 * The figures and fields a header or footer, a note or a text box takes back when its own text is
 * pasted into it again (the rest go in as the text they showed). A header or footer: what Insert
 * puts there (pictures, structures, page numbers and other fields; no tables, text boxes, notes,
 * lists, citations or equations). A note: its citations only (a Word file's notes bring them, and
 * Save keeps them; a picture there would be left out of the Word file). A text box: what a pasted
 * text box keeps (pictures, structures, equations and fields), not tables, text boxes, notes or lists.
 */
const LISTS_AND_BOXES = ['table', 'textbox', 'bib', 'toc', 'tof', 'index', 'toa', 'note'];
const BOX_TAKES: Record<OwnBox, (kind: string) => boolean> = {
  hf: (k) => !LISTS_AND_BOXES.includes(k) && k !== 'cite' && k !== 'math',
  note: (k) => k === 'cite',
  textbox: (k) => !LISTS_AND_BOXES.includes(k),
};

/** What a header, note or text box takes live from a copy made in the document's text or a table cell: citations, fields, numbers and references, not figures (a header, only fields, as from the Insert tab). */
const takesFromText = (kind: OwnBox) => (k: string): boolean => (kind === 'hf' ? k === 'field' : ['cite', 'field', 'seq', 'ref', 'si'].includes(k) && BOX_TAKES[kind](k));

/** A paragraph's settings without its style and those for the page it was on (breaks, lines kept together), which mean nothing in a box. */
const offThePage = ({ style: _s, pageBreak: _p, colBreak: _c, keepNext: _n, keepLines: _k, noWidow: _w, clear: _f, ...p }: ParaStyle): ParaStyle => p;

/** What a table cell takes none of in a paste (a table goes in as a table in the cell). */
const NOT_IN_CELL = LISTS_AND_BOXES.filter((k) => k !== 'table');
/** What a copy's text for other programs leaves out (of a note or a citation, all but its number). */
const NOT_AS_TEXT = ['drawing', 'picture', 'math', 'cite', ...NOT_IN_CELL];
/** What a paste left out, and what it was pasted into, for the message that says so. */
const LEFT_OUT_NAMES: Partial<Record<DocObject['kind'], string>> = {
  drawing: 'structures', picture: 'pictures', textbox: 'text boxes', table: 'tables', note: 'notes', math: 'equations', cite: 'citations',
  bib: 'bibliography', toc: 'table of contents', tof: 'table of figures', index: 'index', toa: 'table of authorities',
};
const BOX_NAMES: Record<OwnBox | 'cell', string> = { hf: 'a header or footer', note: 'a note', textbox: 'a text box', cell: 'a table cell' };

/** What the paragraphs' styles show their text in, for a paste elsewhere that keeps the source's formatting: the font and size (bold, italic and color are each run's own, so text whose bold was turned off has none). */
const looksOf = (t: DocText, paras: ParaStyle[] | undefined): rt.RunStyle[] => (paras?.length ? paras : [{}]).map((p) => { const { font, size } = runStyleOf(styleOf(t, p)); return { font, size }; });

/** Where an object put in goes (DocumentMode.pasteSpot): the caret, and the rows of the table typed in, by which a row or column put in or taken out is seen. */
export interface DocSpot { where: string; table: { rows: TableData['rows']; r: number; c: number } | null }

/**
 * The target of a reference pasted with `ids` (its id in the copy → here): its pasted caption, or
 * the caption it pointed to here when that was not copied. A compound number pasted as another
 * mention of the number still here (pastedObjects makes it a reference to that number): that number.
 * Pasted into a box (`placed`, the objects the box took): a caption copied but left out of the box
 * points at nothing (-1), as one not copied from another document does.
 */
function pastedTarget(target: number, ids: Map<number, number>, objects: Record<number, DocObject>, placed?: Set<number>): number {
  const id = ids.get(target);
  if (id === undefined) return target;
  const to = objects[id];
  if (to?.kind === 'ref') return to.target;
  return !placed || placed.has(id) ? id : -1;
}

/** What tells one embedded file from another that has taken its object's number: its name and contents. */
const heldKey = (e: { name?: string; data: string }): string => `${e.name ?? ''}\n${hashLong(e.data)}`;

export class DocumentMode {
  /** The pane being worked in: the document's view, or with View > Document > Split Window, the one clicked last. */
  view: DocView;
  /** Every pane on the document (two while split). */
  private views: DocView[] = [];
  /** View > Document > Split Window: the second pane, under the first, and the bar between them. */
  private split: { view: DocView; host: HTMLDivElement; bar: HTMLDivElement } | null = null;
  /** A Zotero command is under way (one at a time). */
  private zoteroRunning = false;
  /** Each open document's id for Zotero. */
  private zoteroIds = new WeakMap<object, string>();
  /** Where the caret was last in Outline view (to step over folded text in the direction it went). */
  private lastFocus = 0;
  /** How many paragraphs the text had (Outline's folded headings move with the text). */
  private paraCountWas = 0;
  /** The text as last seen, and (by the text it made) where each Move Up or Move Down put the paragraphs: Undo and Redo of one move Outline's folded headings with them. */
  private foldsText: DocText | null = null;
  private foldMoves = new WeakMap<DocText, { from: DocText; moved: (p: number) => number }>();
  /** Read Mode is showing, from this page (the left of the two). */
  private reading = false;
  private readPage = 0;
  /** The arrangement and zoom before Read Mode, to go back to. */
  private readWas: { zoom: number; perRow: number; sideways: boolean } | null = null;
  /** The Outlining tab was put in front for Outline view (it goes when Outline does). */
  private outlineTabFor: DocFile | null = null;
  tab: Tab | null = null;
  private ta: HTMLTextAreaElement;
  private panel: DocPanel;
  /** The Font group's corner box (made the first time it opens). */
  private fontBox: FontBox | null = null;
  private ribbon: HTMLElement;
  private caretOn = true;
  private blink: ReturnType<typeof setInterval> | null = null;
  private clicks = { n: 0, time: 0, at: { x: 0, y: 0 } };
  /** The text's selection before the last single click, for a double-click that isn't about the text (one in a page's margin). */
  private beforeClick: { f: DocFile; anchor: number; focus: number } | null = null;
  /**
   * Above zero while a click picks something or a header is left: the caret moving then doesn't
   * scroll the window (what was clicked is where it is on the screen; leaving a header keeps the
   * page scrolled to), as in Word. Moving the caret with the keys or typing still brings it into view.
   */
  private holdView = 0;
  /** Run `f` with the window kept where it is (see holdView). */
  private stayPut<T>(f: () => T): T {
    this.holdView++;
    try { return f(); } finally { this.holdView--; }
  }
  private dragging:
    | { kind: 'text' }
    | { kind: 'box' }
    | { kind: 'resize'; id: number; w0: number; h0?: number; scale0: number; /** The scale at which it is as wide as it can be shown. */ most?: number; x0: number; left?: boolean; top?: boolean; float?: Float; /** Set once the drag has made its undo step (the moves after it join that step). */ recorded?: boolean; /** Where a point is with the figure's turn taken off. */ flat?: (p: Vec) => Vec; /** One turned and floating: how it floated, moved as it is sized so the corner across stays where it shows. */ turned?: Turned }
    | { kind: 'move'; id: number; from: { x: number; y: number }; float: Float; moved: boolean; others: [number, Float][]; boxes?: FloatBoxAt[]; to?: { x: number; y: number } }
    | { kind: 'inline'; id: number; from: { x: number; y: number }; to: number | null }
    | { kind: 'paint'; drag: PaintDrag }
    | { kind: 'column'; edge: ColumnEdge; press: PointerEvent; from: number; /** How far it is dragged (points), and how far it can go. */ dx: number; reach: [number, number]; /** Points each point of the drag changes the column by (a centered table grows on both sides). */ by: number; moved: boolean }
    | { kind: 'figure'; geo?: string; from: { x: number; y: number }; to: { x: number; y: number } }
    | { kind: 'shape'; id: number; w0: number; h0: number; from: { x: number; y: number }; /** A step of Undo made for this drag already (the moves after it join it). */ stepped?: boolean }
    | { kind: 'offer' }
    | { kind: 'frame'; id: number; frame: FigureFrame; k: number; min: { w: number; h: number }; from: { x: number; y: number }; flat?: (p: Vec) => Vec; turned?: Turned; /** A step of Undo made for this drag already (the moves after it join it). */ stepped?: boolean }
    | null = null;
  /** Making a document's structures figures: the offer when it opens, and the preview of the figures. */
  private readonly figureOffer: FigureOffer;
  /** Insert > Figure or Shapes: the next drag on the page draws a figure's area, or the shape (a click: one of its own size). */
  private placeNext: { geo?: string } | null = null;
  private plainPaste = false;
  /** Cells chosen together by dragging across them (Table commands work on all of them). */
  private get cellRange(): ({ id: number } & CellBlock) | null { return this.chosen; }
  private set cellRange(b: ({ id: number } & CellBlock) | null) {
    const was = this.chosen;
    this.chosen = b;
    // (the hidden field holds what is chosen, for Copy)
    if (was !== b) this.syncInput();
  }
  private chosen: ({ id: number } & CellBlock) | null = null;
  /** The cell a drag across cells started in. */
  private cellAnchor: { id: number; r: number; c: number } | null = null;
  /** Table Design: styles, borders, margins, and text to table. */
  readonly tables: DocTablesUI;
  /** Restrict Editing, form fields, the index and the table of authorities. */
  private indexes: DocIndexUI;
  /** View > Navigation Pane. */
  readonly nav: DocNav;
  /** Insert > Cover Page, Blank Page, Quick Parts, Date and Time, and cross-references. */
  readonly inserts: DocInsertUI;
  /** References ▸ Compounds and SI: the manuscript's link to its SI project. */
  readonly siUi: DocSiUI;
  private readonly siPanel: DocSiPanel;
  /** Counts the changes of SI projects, and the count each document last followed. */
  private siTick = 0;
  private siSeen = new WeakMap<DocFile, number>();
  /** A name for each open document, to know a copy pasted back into the document it came from. */
  private docKeys = new WeakMap<DocFile, string>();
  private docKey(f: DocFile): string {
    let k = this.docKeys.get(f);
    if (!k) { k = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`; this.docKeys.set(f, k); }
    return k;
  }
  /** Home > Borders, Shading and Sort. */
  readonly paragraphs: DocParagraphUI;
  readonly proofing: DocProofingUI;
  readonly arranging: DocArrangeUI;
  private speller: Speller | null = null;
  private spellerAsked = false;
  private dictSeen: string[] | null = null;
  /** The speller's personal words as given then: another editor may have given it others since (it is one for all). */
  private dictGiven: ReadonlySet<string> | undefined;
  private prefsSig = '';
  private checkCache = new Map<string, { spell: [number, number][]; issues: Issue[] }>();

  /** The words left as written, the dictionary or the checks changed: every tab's text is checked again. */
  wordsChanged(): void {
    this.checkCache.clear();
    this.checked = null;
    this.redraw();
  }
  private checked: { t: DocText; spell: [number, number][]; issues: Issue[] } | null = null;
  private menu: HTMLDivElement | null = null;
  private finder: DocFind;
  /** The words the Navigation Pane is searching for, shown found on the pages (as Word does) while Find and Replace isn't: in the document it searched. */
  private navFound: { f: DocFile; q: string } | null = null;
  private navHits: { t: unknown; q: string; hits: [number, number][]; cells: NonNullable<Overlay['foundCells']> } | null = null;

  /** What the pages show found: Find and Replace's finds, or else the Navigation Pane's, in table cells too (worked out again only when the text changes). */
  private foundNow(f: DocFile): Pick<Overlay, 'found' | 'foundCells'> {
    if (this.finder.open) return { found: this.finder.hits, foundCells: this.finder.cellHits };
    if (this.navFound?.f !== f) return { found: [] };
    const q = this.navFound.q;
    let k = this.navHits;
    if (!k || k.t !== f.t || k.q !== q) {
      k = { t: f.t, q, hits: [], cells: [] };
      for (const { cell, start, end } of searchDocument(f.t, q)) if (cell) k.cells.push({ ...cell, start, end }); else k.hits.push([start, end]);
      this.navHits = k;
    }
    return { found: k.hits, foundCells: k.cells };
  }

  /** The last copy made here: pasting the same text back brings its figures and fields too (and the references its citations cite). */
  private clip: (OwnCopy & { text: string; /** The mark its HTML carries (OWN_STAMP). */ stamp?: string }) | null = null;
  /** The own clipboard type as the last copy made here wrote it (the same text pasted back is that copy, taken as it is). */
  private clipJson: string | null = null;
  /** The pixel size of a picture copied here on its own (it goes out as a PNG): pasted back, it is the copy above. */
  private clipPicture: { w: number; h: number; thumbs?: number[][] | null } | null = null;
  /** A figure copied or cut on its own (as a drawing, for ChemDraw and Word): which copy that was, so pasting it back here brings the figure whole (its frame, picture and look). */
  private clipFigure: { stamp: number; clip: OwnCopy } | null = null;
  /** Review > New Comment: comments beside the page. */
  readonly comments: DocComments;
  /** The original pictures beside figures converted from them (in the comment column). */
  readonly notes: OriginalNotes;
  /** View > Ruler: the paragraph's indents and tab stops above the pages. */
  private ruler: Ruler;
  /** Home > Styles > More Styles: every style, to apply, change and make. */
  private stylesPane: StylesPane;
  private readonly closeMenuOutside = (e: Event) => { if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu(); };

  constructor(private host: DocModeHost) {
    // the shared Font group in the ribbon (done once for the page; main.ts usually has already)
    installFontGroups();
    const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
    const docHost = $<HTMLDivElement>('#doc-host');
    this.view = new DocView(docHost);
    this.setupView(this.view);
    this.ribbon = $('#doc-ribbon');
    // (the Bullet Library's and Multilevel List's choices, shared with the SI Project's ribbon)
    fillListPickers(this.ribbon);
    this.ta = document.createElement('textarea');
    this.ta.className = 'text-input doc-input';
    this.ta.setAttribute('aria-label', 'Document text');
    this.ta.spellcheck = false;
    this.ta.autocomplete = 'off';
    this.ta.setAttribute('autocorrect', 'off');
    this.ta.setAttribute('autocapitalize', 'off');
    this.ta.wrap = 'off';
    docHost.append(this.ta);
    this.finder = new DocFind(docHost, {
      file: () => this.file,
      focus: () => this.focus(),
      flash: (msg, ms) => this.host.flash(msg, ms),
      redraw: () => this.redraw(),
      select: (place) => this.pickPlace(place),
      inCell: () => { const b = this.file?.box; return b?.cell ? { cell: { id: b.id, ...b.cell }, start: b.ed.start, end: b.ed.end } : null; },
      settle: () => this.stopBox(),
      changed: () => this.typingAgain(),
    });
    this.panel = new DocPanel($('#doc-body'), {
      file: () => this.file,
      run: (cmd) => this.run(cmd),
      focus: () => this.focus(),
      flash: (msg, ms) => this.host.flash(msg, ms),
      hfChange: (change) => this.hfChange(change),
      styleChange: (change) => this.styleChange(change),
      editFigure: (id) => this.editFigure(id),
      pickedParas: () => this.pickedParas(),
      onBlock: (change) => this.onBlock(change),
      block: () => {
        const b = this.file?.box?.cell ? this.rangeNow() : null, o = b ? this.file!.t.objects[this.cellRange!.id] : undefined;
        return b && o?.kind === 'table' ? { id: this.cellRange!.id, cells: blockCells(o.table, b) } : null;
      },
      picked: () => this.pickedObject() ?? (this.file?.box && !this.file.box.cell ? this.file.box.id : null),
      setScale: (id, k) => this.setScale(id, k),
      setWrap: (id, w) => this.setWrap(id, w),
      setFloat: (id, fl) => this.setFloat(id, fl),
      setBoxWidth: (id, w) => this.setBoxWidth(id, w),
      setFill: (id, c) => this.setFill(id, c),
      setLook: (id, patch) => this.setLook(id, patch),
      lookOf: (id) => this.lookOf(id),
    });
    this.figureOffer = new FigureOffer($('#doc-pane'), {
      view: () => this.view,
      views: () => this.views,
      apply: (t, kind) => { const made = !!this.file?.ed.update(t, kind); this.focus(); return made; },
      file: () => this.file,
      redraw: () => this.redraw(),
      flash: (msg) => this.host.flash(msg),
      allowed: () => this.host.offerFigures?.() ?? true,
    });
    this.comments = new DocComments(docHost, this.view, {
      file: () => this.file,
      focus: () => this.focus(),
      flash: (msg, ms) => this.host.flash(msg, ms),
      askName: () => this.askReviewName(),
      changed: () => this.typingAgain(),
    });
    this.notes = new OriginalNotes({
      objects: () => this.file?.t.objects ?? null,
      placeOf: (id) => this.placeOnPage(id),
      drawingIn: () => this.inPlace?.id ?? null,
      mode: () => this.originalPictures,
      zoom: () => this.view.zoom,
      showing: () => !!this.file && this.view.scroller.isConnected && this.view.scroller.offsetParent !== null,
      setTrace: (id, patch) => this.setTrace(patch, id),
      more: (id, x, y) => this.originalPictureMenu(id, x, y),
    });
    this.comments.extras = () => this.notes.cards();
    this.ruler = new Ruler($('#doc-ruler'), {
      geometry: () => this.rulerGeometry(),
      setParas: (patch, what) => { if (this.file && !this.file.box) this.ed.setSelectedParas(patch, what); },
      focus: () => this.focus(),
    });
    this.stylesPane = new StylesPane({
      doc: () => { const f = this.file; return f && !f.box ? { t: f.t, para: this.ed.currentPara(), look: this.ed.currentStyle(), at: `${this.ed.anchor}:${this.ed.focus}` } : null; },
      applyPara: (id) => { if (this.file) { this.run(`style-id:${id}`); } },
      applyChar: (id) => this.applyCharStyle(id),
      newStyle: () => void this.newStyle(),
      modify: (kind, id) => void this.modifyStyle(kind, id),
      remove: (kind, id) => this.removeStyle(kind, id),
      focus: () => this.focus(),
    });
    this.indexes = new DocIndexUI({
      file: () => this.file,
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
      insertObject: (o, kind) => this.insertObject(o, kind),
      goToCell: (x) => { if (x) this.startCell(x.id, x.r, x.c); else this.stopBox(); },
      goToBox: (id) => { this.startBox(id); },
    });
    this.tables = new DocTablesUI({
      file: () => this.file,
      target: () => this.tableTarget(),
      block: () => this.chosenBlock(),
      setTable: (id, t, kind) => this.setTable(id, t, kind),
      textW: () => this.file?.layout().textW ?? 468,
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
      leaveCell: () => this.stopBox(),
      startCell: (id, r, c) => { this.startCell(id, r, c); },
      changed: () => { this.updateRibbon(); this.redraw(); },
    });
    this.nav = new DocNav($('#doc-pane'), {
      text: () => this.file?.t ?? null,
      file: () => this.file,
      fields: () => this.file!.layout().fields,
      caretPara: () => { const f = this.file; return f ? paraAt(f.ed.text, f.ed.start) : 0; },
      goToPara: (p) => this.goToPara(p),
      goToHit: (hit) => this.goToHit(hit),
      apply: (t, kind, para, moved) => {
        const f = this.file;
        if (!f) return;
        this.stopBox();
        const at = paraRange(rt.plainText(t.runs), para).start;
        this.movingFolds(moved, () => { f.ed.update(t, kind, at, at); });
        this.goToPara(para);
      },
      level: (para, op) => this.navLevel(para, op),
      deleteBlock: (para) => this.navDelete(para),
      showFound: (q) => { this.navFound = q && this.file ? { f: this.file, q } : null; this.redraw(); },
      resized: () => { for (const v of this.views) v.resize(); this.redraw(); },
      focus: () => this.focus(),
    });
    this.siUi = new DocSiUI({
      file: () => this.file,
      ed: () => this.ed,
      insertObject: (o, kind, look) => this.insertObject(o, kind, look),
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
      si: () => this.host.si?.() ?? null,
      reveal: () => this.host.revealSide?.(),
      stopBox: () => this.stopBox(),
      cellAgain: () => { this.cellAgain(); this.boxAgain(); },
      typingAgain: () => this.typingAgain(),
    });
    this.siPanel = new DocSiPanel($('#msi-section'), $('#msi-body'), this.siUi, {
      file: () => this.file,
      ed: () => this.ed,
      insertObject: (o, kind, look) => this.insertObject(o, kind, look),
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
      si: () => this.host.si?.() ?? null,
      picture: (link, key) => this.host.siPicture?.(link, key) ?? Promise.resolve(null),
    });
    // Insert > Cover Page: each design's own first page in the gallery
    registerGalleryPics('cover', (v) => coverPic(v, COVER_ACCENTS[0][0]));
    this.inserts = new DocInsertUI({
      file: () => this.file,
      ed: () => this.ed,
      insertObject: (o, kind) => this.insertObject(o, kind),
      stopBox: () => this.stopBox(),
      typingAgain: () => this.typingAgain(),
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
      quickParts: () => this.host.quickParts?.() ?? [],
      setQuickParts: (list) => this.host.setQuickParts?.(list),
      author: () => reviewAuthor(),
    });
    this.paragraphs = new DocParagraphUI({
      file: () => this.file,
      ed: () => this.ed,
      onBlock: (change) => this.onBlock(change),
      table: () => { const tg = this.tableTarget(); return tg ? { id: tg.id, t: tg.t } : null; },
      setTable: (id, t, kind) => this.setTable(id, t, kind),
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
    });
    this.arranging = new DocArrangeUI({
      file: () => this.file,
      picked: () => this.pickedObject(),
      pick: (id) => {
        const f = this.file;
        const at = f ? objectOffsets(f.t.runs).get(id) : undefined;
        if (!f || at === undefined) return;
        this.stopBox();
        f.ed.select(at, at + 1);
        const c = f.ed.caret();
        this.view.revealTop({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
        this.changed('selection');
      },
      unpick: () => {
        const f = this.file;
        // (typing in a text box or cell ends: the ribbon's commands are for the figure chosen now)
        this.stopBox();
        if (f && this.pickedObject() !== null) { f.textEd.select(f.textEd.end, f.textEd.end); this.changed('selection'); }
      },
      float: (id) => this.setWrap(id, 'square'),
      changed: () => this.typingAgain(),
      hiddenAt: (id) => {
        const f = this.file, b = f && floatOf(f.t.objects[id]) ? boxesOf(f, [id])[0] : undefined, size = f?.layout().sizes.get(id);
        if (!f || !b || !size) return null;
        const [l, t] = lookExtentOf(f.t.objects[id]);
        return { page: b.page ?? pageAtY(f.layout(), b.y), x: b.x + l, y: b.y + t, w: size.w, h: size.h };
      },
      keepOnPage: (page, ids, at = []) => {
        const f = this.file;
        if (!f) return;
        const lay = f.layout(), to = lay.pages[page];
        const boxes = boxesOf(f, ids);
        if (!to || !boxes.some((b) => pageOfBox(lay, b) !== page)) return;
        // (each at its place on the page it is on, one of the group on another page than the first too: that one where it is given)
        this.floatOnPage(page, boxes.map((b) => { const here = boxOnPage(lay, b, page), put = at.find((q) => q.id === b.id); return put ? { ...here, x: to.x + put.x, y: to.top + put.y } : here; }));
      },
      flash: (msg, ms) => this.host.flash(msg, ms),
    });
    this.proofing = new DocProofingUI({
      file: () => this.file,
      speller: () => this.speller,
      checks: () => this.checksAll(),
      pickedText: () => (this.file ? this.wideText(this.file) : null),
      addWord: (w) => setTypingPrefs({ dictionary: [...typingPrefs.dictionary, w] }),
      ignoreWord: (w) => { leaveAsWritten(w); this.speller?.ignore(w); this.wordsChanged(); },
      show: (a, b) => {
        const f = this.file;
        if (!f || !this.pickPlace(flatText(f.t).placeOf(a, b))) return;
        const c = this.ed.caret();
        this.view.revealTop({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
        this.changed('selection');
      },
      settle: () => this.stopBox(),
      flash: (msg, ms) => this.host.flash(msg, ms),
      focus: () => this.focus(),
    });
    this.wireInput();
    this.wirePointer(this.view);
    this.wireRibbon();
  }

  get file(): DocFile | null {
    return this.tab?.document ?? null;
  }

  /** Where typing goes: the text box being typed into, or the document (or, while a command changes the cells dragged across, their text). */
  private get ed() {
    return this.blockEd ?? this.file!.textEd;
  }
  private blockEd: TextEditing | null = null;

  /** Format Painter, while the brush is held (set by the app): a click or drag in the text paints it. */
  painter: ((ed: TextEditing) => void) | null = null;

  /** Format Painter: the look of the selection (or of the text at the caret) where typing goes. */
  pickLook(): TextLook | null {
    return this.file && !this.reading ? this.ed.pickLook() : null;
  }

  /** Format Favorites: give the selection (or the word at the caret) a text look kept. False when there was nothing to give it to. */
  paintLook(look: TextLook): boolean {
    if (!this.file || this.reading) return false;
    let done = false;
    return this.onBlock((ed) => { done = ed.paintLook(look); }) ? done : this.ed.paintLook(look);
  }

  /**
   * Format Favorites: the fill and outline of the picked shape, text box, figure or picture
   * (null when the caret is in text instead), so a favorite can carry them to other modes.
   */
  objectLook(): ObjectLook | null {
    if (!this.file || this.reading) return null;
    const id = this.pickedObject();
    return id !== null ? docObjectLook(this.file.t.objects[id]) : null;
  }

  /**
   * Format Favorites: give the picked shape, text box, figure or picture a favorite's fill and
   * outline (one step to undo). False when nothing is picked or the favorite has neither.
   */
  paintObjectLook(look: ObjectLook, name: string): boolean {
    const f = this.file;
    const id = this.pickedObject();
    if (!f || id === null || this.reading) return false;
    const next = withObjectLook(f.t.objects[id], look);
    if (!next) return false;
    return this.putObject(id, next, `Format Favorite “${name}”`);
  }

  /** Insert > Symbol: type a character where the caret is. False when the text can't be typed in (Read Mode). */
  insertText(text: string): boolean {
    if (!this.file || this.reading) return false;
    this.ed.type(text);
    return true;
  }

  /** The Assistant: the selected text where typing goes ('' when nothing is selected). */
  selectedText(): string {
    if (!this.file) return '';
    const ed = this.ed;
    return ed.text.slice(ed.start, ed.end);
  }

  /** The Assistant: the document's body text, whole (what is sent is cut, and said to be, by cappedText). */
  documentText(): string {
    return this.file ? this.file.ed.text : '';
  }

  /** The last step of Undo in what is being typed in now, to tell whether anything was done since (the Assistant's Undo). */
  undoMark(): object | undefined {
    return this.file ? this.ed.lastStep : undefined;
  }

  /**
   * The Assistant: write text in place of the selection, or after it (on a paragraph of its
   * own), as one step of Undo. False when the text wasn't put in (Read Mode, a protected document).
   */
  writeText(text: string, replace: boolean): boolean {
    if (!this.file || this.reading) return false;
    const ed = this.ed, before = ed.t, { anchor, focus } = ed;
    if (!replace) {
      ed.setCaret(ed.end);
      if (ed.end > 0 && ed.text[ed.end - 1] !== '\n') text = '\n' + text;
    }
    ed.pastePlain(text);
    if (ed.t !== before) return true;
    ed.select(anchor, focus);
    return false;
  }

  /** Start typing into a text box (the caret at the end of its text, or at a point on it). */
  private startBox(id: number, at?: { x: number; y: number }): boolean {
    const f = this.file;
    if (!f) return false;
    // (ink takes no text)
    if (isInkObject(f.t.objects[id])) return false;
    const ed = f.editBox(id);
    if (!ed) return false;
    ed.onTyped = (typed) => afterTyping(ed, typed);
    if (at) ed.setCaret(placeAt(ed.layout(), at.x, at.y));
    else ed.setCaret(ed.text.length);
    this.changed('selection');
    return true;
  }

  /** Start typing into a table cell (the caret at a point in it, or at its start or end). */
  private startCell(id: number, r: number, c: number, at: { x: number; y: number } | 'start' | 'end' = 'end'): boolean {
    const f = this.file;
    if (!f) return false;
    if (f.box && (f.box.id !== id || f.box.cell?.r !== r || f.box.cell?.c !== c)) { finishTyped(f.box.ed); f.endBox(); }
    const ed = f.editCell(id, r, c);
    if (!ed) return false;
    ed.onTyped = (typed) => afterTyping(ed, typed);
    if (at === 'start') ed.setCaret(0);
    else if (at === 'end') ed.setCaret(ed.text.length);
    else ed.setCaret(placeAt(ed.layout(), at.x, at.y));
    this.changed('selection');
    return true;
  }

  /** The table cell under a point (in the document's coordinates), if any. */
  private cellAt(p: { x: number; y: number }): { id: number; r: number; c: number } | null {
    const f = this.file;
    if (!f) return null;
    const lay = f.layout();
    // (in a table inside a cell, its own cell)
    let best: { id: number; r: number; c: number; depth: number } | null = null;
    for (const [id, tb] of lay.tables) {
      const o = f.t.objects[id];
      if (o?.kind !== 'table' || (best && best.depth >= tb.depth)) continue;
      const W = tb.xs[tb.xs.length - 1];
      for (let r = 0; r < tb.rows.length; r++) {
        const at = tb.rows[r];
        if (p.x < at.x || p.x > at.x + W || p.y < at.y || p.y > at.y + tb.hs[r]) continue;
        let c = 0;
        while (c < tb.xs.length - 2 && p.x > at.x + tb.xs[c + 1]) c++;
        const cv = coveringCell(o.table, r, c);
        best = { id, r: cv.r, c: cv.c, depth: tb.depth };
        break;
      }
    }
    return best && { id: best.id, r: best.r, c: best.c };
  }

  /** The table picked on its own (a selection of just its character), if any. */
  private pickedTable(): number | null {
    const f = this.file;
    if (!f || f.box) return null;
    const ed = f.ed;
    if (ed.end - ed.start !== 1) return null;
    const id = rt.sliceRuns(ed.t.runs, ed.start, ed.end)[0]?.obj;
    return id !== undefined && f.t.objects[id]?.kind === 'table' ? id : null;
  }

  /** The table and cell the Table tab works on: the cell typed into, or the last cell of the table picked. */
  private tableTarget(): { id: number; r: number; c: number; t: TableData } | null {
    const f = this.file;
    if (!f) return null;
    if (f.box?.cell) {
      const o = f.t.objects[f.box.id];
      return o?.kind === 'table' ? { id: f.box.id, ...f.box.cell, t: o.table } : null;
    }
    const id = this.pickedTable();
    const o = id !== null ? f.t.objects[id] : undefined;
    if (id === null || o?.kind !== 'table') return null;
    const r = o.table.rows.length - 1;
    return { id, ...coveringCell(o.table, r, o.table.cols.length - 1), t: o.table };
  }

  /** Where the caret is in a table cell (to come back to after the drawing tools or a dialog). */
  private cellSpot(): { id: number; r: number; c: number; start: number; end: number } | null {
    const b = this.file?.box;
    return b?.cell ? { id: b.id, ...b.cell, start: b.ed.start, end: b.ed.end } : null;
  }

  private backToCell(s: { id: number; r: number; c: number; start: number; end: number } | null): void {
    const f = this.file;
    if (!s || !f) return;
    if (f.box?.id === s.id && f.box.cell?.r === s.r && f.box.cell.c === s.c) return;
    if (!this.startCell(s.id, s.r, s.c)) return;
    const ed = f.box!.ed;
    const n = ed.text.length;
    ed.select(Math.min(s.start, n), Math.min(s.end, n));
  }

  /** Arrow keys past the edge of a cell: on to the next cell, or out of the table. */
  private cellStep(dir: 'up' | 'down' | 'left' | 'right'): void {
    const tg = this.tableTarget();
    const f = this.file!;
    if (!tg || !f.box?.cell) return;
    const back = dir === 'up' || dir === 'left';
    let to: { r: number; c: number } | null;
    if (dir === 'left' || dir === 'right') to = nextCell(tg.t, tg.r, tg.c, back);
    else {
      const r = tg.r + (back ? -1 : rowSpanOf(tg.t, tg.r, tg.c));
      to = r >= 0 && r < tg.t.rows.length ? coveringCell(tg.t, r, tg.c) : null;
    }
    if (to) { this.startCell(tg.id, to.r, to.c, back ? 'end' : 'start'); return; }
    // out of a table inside a cell: into that cell, before or after the table
    const holder = cellHolding(f.t, tg.id);
    const ho = holder ? f.t.objects[holder.id] : undefined;
    if (holder && ho?.kind === 'table' && this.startCell(holder.id, holder.r, holder.c)) {
      const k = objectOffsets(ho.table.rows[holder.r][holder.c].runs).get(tg.id);
      if (k !== undefined) f.box?.ed.setCaret(back ? k : k + 1);
      this.changed('selection');
      return;
    }
    this.stopBox();
    const at = objectOffsets(f.t.runs).get(tg.id);
    if (at !== undefined) f.ed.setCaret(back ? at : at + 1);
  }

  /** Tab in a table: the next cell (its text selected, as in Word); in the last cell, a new row. */
  private tabCell(back: boolean): void {
    const tg = this.tableTarget();
    if (!tg) return;
    const to = nextCell(tg.t, tg.r, tg.c, back);
    if (to) {
      this.startCell(tg.id, to.r, to.c);
      this.file!.box?.ed.selectAll();
      this.changed('selection');
      return;
    }
    if (!back) this.setTable(tg.id, insertRow(tg.t, tg.t.rows.length), 'Insert Row', { r: tg.t.rows.length, c: 0 });
  }

  /** Change a table in the text (one undo step; `kind` null: part of the step before, as along a Border Painter drag), and go back into a cell of it (the same one, or `go`). */
  setTable(id: number, table: TableData, kind: string | null, go?: { r: number; c: number } | null): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'table') return;
    const keep = go !== undefined ? go : f.box?.id === id ? f.box.cell ?? null : null;
    // (a width Word keeps as a share of the text's goes with the columns, so Word shows the table as wide as here)
    if (typeof table.width === 'object' && typeof o.table.width === 'object' && table.width.pct === o.table.width.pct) {
      const total = (t: TableData) => t.cols.reduce((a, b) => a + b, 0), now = total(table);
      const room = this.tableRoom(f, id) + (f.layout().tables.get(id)?.indent ?? 0);
      if (Math.abs(now - total(o.table)) > 0.5 && room > 0) table = { ...table, width: { pct: Math.max(0.02, Math.min(1000, Math.round((now / room) * 10000) / 100)) } };
    }
    f.endBox();
    // (the Table tab stays up while the table changes)
    this.keepTableTab = true;
    try {
      f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { ...o, table } } } as DocText, kind);
    } finally { this.keepTableTab = false; }
    if (keep && table.rows.length) {
      const cv = coveringCell(table, Math.min(keep.r, table.rows.length - 1), Math.min(keep.c, table.cols.length - 1));
      this.startCell(id, cv.r, cv.c);
    } else this.changed('selection');
  }

  /** How wide a table can be before it passes the edge of the text it is in: its column of the page, or the cell that holds it. */
  private tableRoom(f: DocFile, id: number): number {
    const lay = f.layout();
    const holder = cellHolding(f.t, id);
    const ho = holder ? f.t.objects[holder.id] : undefined;
    const tb = holder ? lay.tables.get(holder.id) : undefined;
    const indent = lay.tables.get(id)?.indent ?? 0;
    if (holder && ho?.kind === 'table' && tb) {
      const m = cellMargins(ho.table, holder.r, holder.c);
      return tb.xs[holder.c + spanOf(ho.table, holder.r, holder.c)] - tb.xs[holder.c] - m.left - m.right - indent;
    }
    return (lay.text.lines.find((l) => l.block === id)?.room ?? lay.textW) - indent;
  }

  /** The Table tab's commands (and the table part of the right-click menu). */
  private tableCommand(cmd: string): void {
    const tg = this.tableTarget();
    if (!tg) { this.host.flash('Click in a table first.'); return; }
    const { id, r, c, t } = tg;
    const f = this.file!;
    const span = spanOf(t, r, c);
    const lay = f.layout();
    // a new column; where it would push the table past the edge of the text, the table keeps its width and every column gets narrower
    const columnIn = (at: number): TableData => {
      const next = insertColumn(t, at, undefined, 'left');
      return { ...next, cols: keepWidth(next.cols, t.cols, this.tableRoom(f, id)) };
    };
    switch (cmd) {
      case 'table-row-above': this.setTable(id, insertRow(t, r), 'Insert Row', { r, c }); break;
      case 'table-row-below': this.setTable(id, insertRow(t, r + rowSpanOf(t, r, c)), 'Insert Row', { r: r + rowSpanOf(t, r, c), c }); break;
      case 'table-col-left': this.setTable(id, columnIn(c), 'Insert Column', { r, c }); break;
      case 'table-col-right': this.setTable(id, columnIn(c + span), 'Insert Column', { r, c: c + span }); break;
      case 'table-del-row':
        if (t.rows.length <= 1) { this.tableCommand('table-delete'); return; }
        this.setTable(id, deleteRow(t, r), 'Delete Row', { r: Math.min(r, t.rows.length - 2), c });
        break;
      case 'table-del-col':
        if (t.cols.length <= 1) { this.tableCommand('table-delete'); return; }
        this.setTable(id, deleteColumn(t, c, 'left'), 'Delete Column', { r, c: Math.min(c, t.cols.length - 2) });
        break;
      case 'table-delete': {
        // a table inside a cell: out of the cell's text
        const holder = cellHolding(f.t, id);
        const ho = holder ? f.t.objects[holder.id] : undefined;
        if (holder && ho?.kind === 'table') {
          const cell = ho.table.rows[holder.r][holder.c];
          this.stopBox();
          this.setTable(holder.id, setPart(ho.table, holder, { runs: cell.runs.filter((x) => x.obj !== id), paras: cell.paras }), 'Delete Table', holder);
          break;
        }
        this.stopBox();
        // (out of the text, or out of the text box or note that holds it)
        if (!this.deleteFigure(f, id, 'Delete Table') && !f.t.protect) this.host.flash('This table can\'t be deleted from here: click just before it and press Delete.');
        break;
      }
      case 'table-select': this.stopBox(true); break;
      case 'table-merge':
        if (!canMerge(t, r, c, 'right')) { this.host.flash(c + span >= t.cols.length ? 'There is no cell to the right to merge with.' : 'The cell to the right spans other rows: only aligned cells can be merged.'); return; }
        this.setTable(id, mergeRight(t, r, c), 'Merge Cells', { r, c });
        break;
      case 'table-merge-down':
        if (!canMerge(t, r, c, 'down')) { this.host.flash(r + rowSpanOf(t, r, c) >= t.rows.length ? 'There is no cell below to merge with.' : 'The cell below is a different width: only aligned cells can be merged.'); return; }
        this.setTable(id, mergeDown(t, r, c), 'Merge Cells', { r, c });
        break;
      case 'table-split': this.setTable(id, splitCell(t, r, c), 'Split Cells', { r, c }); break;
      case 'table-nest': void this.insertTable(true); break;
      case 'table-lines-grid': case 'table-lines-acs': case 'table-lines-none':
        this.setTable(id, { ...t, lines: cmd.slice(12) as TableData['lines'], style: undefined }, 'Table Lines');
        break;
      case 'table-valign-top': case 'table-valign-center': case 'table-valign-bottom': {
        const v = cmd.slice(13);
        this.setTable(id, valignCells(t, (rr, cc) => this.inChosen(tg, rr, cc), v as 'top' | 'center' | 'bottom'), 'Cell Alignment');
        break;
      }
      case 'table-shade-none': this.shade(undefined); break;
      case 'table-align-left': case 'table-align-center': case 'table-align-right': this.alignColumn(cmd.slice(12) as 'left' | 'center' | 'right'); break;
      case 'table-fit': this.setTable(id, fitDocColumns(t, f, lay.textW), 'Fit Columns'); break;
      case 'table-even': this.setTable(id, { ...t, cols: evenColumns(t.cols, lay.textW) }, 'Even Columns'); break;
      case 'table-fill-width': this.setTable(id, { ...t, cols: fillColumns(t.cols, lay.textW) }, 'Fit to Page'); break;
      // (header rows set here repeat at the top of each page, as Word's Repeat Header Rows)
      case 'table-head-more': this.setTable(id, { ...t, head: Math.min(t.rows.length, t.head + 1), noRepeat: undefined }, 'Header Rows'); break;
      case 'table-head-less': this.setTable(id, { ...t, head: Math.max(0, t.head - 1), noRepeat: undefined }, 'Header Rows'); break;
      case 'table-styles': {
        const r0 = this.view.host.getBoundingClientRect();
        this.tables.styleGallery(r0.left + 40, r0.top + 8);
        break;
      }
      case 'table-borders': {
        const r0 = this.view.host.getBoundingClientRect();
        this.tables.bordersMenu(r0.left + 40, r0.top + 8);
        break;
      }
      case 'table-painter': this.tables.setPainting(!this.tables.painting); break;
      case 'table-gridlines':
        this.view.gridlines = !this.view.gridlines;
        for (const x of this.views) x.gridlines = this.view.gridlines;
        this.updateRibbon();
        this.redraw();
        break;
      case 'table-margins': void this.tables.cellMarginsDialog(); break;
      case 'table-to-text': void this.tables.tableToTextDialog(); break;
      case 'table-split-table': this.tables.splitTable(); break;
      case 'table-merge-cells': {
        const b = this.rangeNow();
        if (!b || !canMergeBlock(t, b)) { this.host.flash('Drag across the cells to merge first (a block that doesn\'t cut through a merged cell).'); return; }
        this.cellRange = null;
        this.setTable(id, mergeBlock(t, b), 'Merge Cells', { r: b.r0, c: b.c0 });
        break;
      }
      default: {
        const look = /^table-look-(\w+)$/.exec(cmd);
        if (look && LOOK_OPTIONS.some(([k]) => k === look[1])) { this.tables.toggleLook(look[1] as keyof TableLook); break; }
        const border = /^table-border-(\w+)$/.exec(cmd);
        if (border) { this.tables.borders(border[1] as Parameters<DocTablesUI['borders']>[0]); break; }
        this.host.flash(`Unknown table command ${cmd}`);
      }
    }
  }

  /** The paragraphs of every cell dragged across (a cell that keeps none has one with nothing set), or null with no cells chosen. */
  private blockParas(): ParaStyle[] | null {
    const f = this.file, b = f?.box?.cell ? this.rangeNow() : null;
    const o = b ? f!.t.objects[this.cellRange!.id] : undefined;
    return b && o?.kind === 'table' ? blockCells(o.table, b).flatMap(({ r, c }) => { const p = o.table.rows[r][c].paras; return p?.length ? p.map((x) => x ?? {}) : [{}]; }) : null;
  }

  /** The settings of every paragraph selected, those of cells dragged across too (none with the caret in one). */
  private pickedParas(): ParaStyle[] {
    const ed = this.file?.textEd;
    if (!ed) return [];
    const [first, last] = ed.selectedParas();
    return this.blockParas() ?? (last > first ? ed.t.paras.slice(first, last + 1).map((p) => p ?? {}) : []);
  }

  /**
   * Change the text of every cell dragged across, in one step of Undo: `change` is given their text
   * as one, all of it selected. False (and nothing done) with no cells chosen, or already in here.
   */
  private onBlock(change: (ed: TextEditing) => void): boolean {
    const f = this.file, b = f?.box?.cell && !this.blockEd ? this.rangeNow() : null;
    const o = b ? f!.t.objects[this.cellRange!.id] : undefined;
    if (!f || !b || o?.kind !== 'table') return false;
    const cells = blockCells(o.table, b);
    const was = cells.map(({ r, c }): OwnText => { const x = o.table.rows[r][c]; return { runs: x.runs, paras: x.paras ?? [] }; });
    const ed = f.apart(joinTexts(was));
    ed.selectAll();
    const t0 = ed.t;
    this.blockEd = ed;
    try { change(ed); } finally { this.blockEd = null; }
    const now = ed.t !== t0 ? partTexts(ed.t, was) : null;
    if (now) this.putCells(cells, (_x, i) => now[i]);
    return true;
  }

  /** Other cells are dragged across now, or none: the page, the ribbon, the Side Panel and the status bar show it. */
  private cellsShown(): void {
    this.updateRibbon();
    this.panel.update();
    this.redraw();
    this.updateStatus();
  }

  /** Delete the text of every cell dragged across, in one step of Undo (the cells stay, and stay chosen). `cut`: their index entries, citations and bookmarks go with it, as the copy has them (once that is accepted, where Track Changes keeps the text). */
  private clearBlock(cut = false): boolean {
    const f = this.file, b = f?.box?.cell ? this.rangeNow() : null;
    const o = b ? f!.t.objects[this.cellRange!.id] : undefined;
    if (!f || !b || o?.kind !== 'table') return false;
    this.putCells(blockCells(o.table, b).filter(({ r, c }) => { const x = o.table.rows[r][c]; return x.runs.some((r) => r.text) || (cut && x.paras?.some((p) => p?.marks || p?.xe || p?.ta)); }), (x) => {
      const ed = f.apart(x);
      ed.selectAll();
      ed.replaceSelection([], undefined, 'delete');
      // (with Track Changes the text is only marked deleted, and they go when that is accepted)
      return cut ? { ...ed.t, paras: ed.text ? noteCut(ed.t.paras) : ed.t.paras.map(bareMarks) } : ed.t;
    });
    return true;
  }

  /** New text for some of the cells of the table with cells chosen in it: one step of Undo, typing left in the cell it was in. */
  private putCells(cells: { r: number; c: number }[], text: (was: OwnText, i: number) => OwnText): void {
    const f = this.file!, id = this.cellRange!.id;
    let i = 0;
    const next = changeCells(f.t, cells.map((x) => ({ id, ...x })), (x) => text(x, i++)).objects[id];
    if (cells.length && next?.kind === 'table') this.setTable(id, next.table, 'Edit Table');
  }

  /** Whether a cell is one the cell commands change: the cells dragged across, the cell typed into, or every cell of a picked table. */
  private inChosen(tg: { r: number; c: number }, r: number, c: number): boolean {
    const b = this.rangeNow();
    if (b) return r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1;
    return !this.file?.box?.cell || (r === tg.r && c === tg.c);
  }

  /** The cells dragged across, while they are still in the table being worked on. */
  private rangeNow(): CellBlock | null {
    const b = this.cellRange;
    const tg = this.tableTarget();
    if (!b || !tg || tg.id !== b.id || b.r1 >= tg.t.rows.length || b.c1 >= tg.t.cols.length) return null;
    return b;
  }

  /** The cells the border and margin commands work on: those dragged across, the cell typed into, or the whole table. */
  private chosenBlock(): CellBlock | null {
    const tg = this.tableTarget();
    if (!tg) return null;
    const b = this.rangeNow();
    if (b) return b;
    if (this.file?.box?.cell) return { r0: tg.r, c0: tg.c, r1: tg.r + rowSpanOf(tg.t, tg.r, tg.c) - 1, c1: tg.c + spanOf(tg.t, tg.r, tg.c) - 1 };
    return { r0: 0, c0: 0, r1: tg.t.rows.length - 1, c1: tg.t.cols.length - 1 };
  }

  // ---------------------------------------------------------------- the Navigation pane

  /** Go to a paragraph (a heading picked in the Navigation pane): the caret at its start, scrolled to the top. */
  private goToPara(p: number): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const text = f.ed.text;
    const at = paraRange(text, Math.min(p, paraCount(text) - 1)).start;
    f.ed.setCaret(at);
    const c = f.ed.caret();
    this.view.revealTop({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
    this.focus();
    this.changed('selection');
  }

  /** Go to a paragraph of the document's text (an accessibility issue in it). */
  revealPara(p: number): void {
    this.goToPara(p);
  }

  /** Go to a section's header or footer (an accessibility issue in it), typed into on the first page that shows it, with the figure or table `id` in it picked. */
  revealHf(section: number, key: HfKey, id?: number): void {
    const f = this.file;
    if (!f) return;
    if (continuous(f.view.kind)) this.setViewKind('print');
    const secs = sectionsOf(f.t);
    const page = f.layout().pages.findIndex((p) => { const on = hfOnPage(secs, p, kindOf(key)); return on.section === section && on.key === key; });
    if (page < 0) { this.host.flash('No page shows this header or footer now.'); return; }
    if (!this.startHf(page, kindOf(key)) || id === undefined || !f.box) return;
    // (one inside a table or text box there: the table or box is picked)
    let at = 0;
    for (const r of f.box.ed.t.runs) {
      if (r.obj !== undefined && usedObjects({ objects: f.t.objects, runs: [r] }).has(id)) { f.box.ed.select(at, at + r.text.length); return; }
      at += r.text.length;
    }
  }

  /** Pick a structure, picture, chart or table (an accessibility issue about it), in the text or in a table cell. */
  goToObject(id: number): boolean {
    const f = this.file;
    if (!f) return false;
    const offsetIn = (runs: TextRun[]) => {
      let at = 0;
      for (const r of runs) { if (r.obj === id) return at; at += r.text.length; }
      return -1;
    };
    const cell = cellHolding(f.t, id);
    if (cell) {
      const tb = f.t.objects[cell.id];
      const runs = tb?.kind === 'table' ? tb.table.rows[cell.r]?.[cell.c]?.runs ?? [] : [];
      const at = offsetIn(runs);
      if (at < 0 || !this.startCell(cell.id, cell.r, cell.c, 'start')) return false;
      f.box?.ed.select(at, at + 1);
    } else if (boxHolding(f.t, id) !== null) {
      // (in a text box or note: typed into, as a header is by revealHf)
      if (!this.startBox(boxHolding(f.t, id)!) || !f.box) return false;
      const at = offsetIn(f.box.ed.t.runs);
      if (at < 0) return false;
      f.box.ed.select(at, at + 1);
      const c = f.box.ed.caret();
      this.view.revealTop({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
    } else {
      const at = offsetIn(f.ed.t.runs);
      if (at < 0) return false;
      this.stopBox();
      f.ed.select(at, at + 1);
      const c = f.ed.caret();
      this.view.revealTop({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
    }
    this.focus();
    this.changed('selection');
    return true;
  }

  /** Alt Text… for the structure, picture or chart picked (or `id`). True when it was changed. */
  async altText(id = this.arranging.onRibbon()): Promise<boolean> {
    const f = this.file;
    const o = id !== null ? f?.t.objects[id] : undefined;
    if (!f || id === null || !o || (o.kind !== 'drawing' && o.kind !== 'picture')) {
      this.host.flash('Click a structure, picture or chart first, then Alt Text.');
      return false;
    }
    const what = o.kind === 'drawing' ? 'structure or scheme' : o.chart ? 'chart' : 'picture';
    const note = o.kind === 'drawing' ? 'Screen readers read this out in place of the drawing, and Word keeps it as the picture\'s alt text. Left empty, the drawing is described by its SMILES.' : undefined;
    const got = await askAltText(what, o.alt, note);
    const cur = this.file?.t.objects[id];
    if (got === null || !cur || (cur.kind !== 'drawing' && cur.kind !== 'picture') || this.file !== f) return false;
    const next = { ...cur, alt: got || undefined } as DocObject;
    if (!got) delete (next as { alt?: string }).alt;
    this.putObject(id, next, 'Alt Text');
    return true;
  }

  /** Select a stretch of the text, or of a table cell's (typing then goes there). False when the cell isn't there. */
  private pickPlace({ cell, start, end }: TextPlace): boolean {
    const f = this.file;
    if (!f) return false;
    if (cell) {
      this.cellRange = null;
      if (!this.startCell(cell.id, cell.r, cell.c, 'start')) return false;
      f.box?.ed.select(start, end);
    } else {
      this.stopBox();
      f.ed.select(start, end);
    }
    return true;
  }

  /** Go to a place the Navigation pane's search found (in the text, or in a table cell). */
  private goToHit(hit: NavHit): void {
    const f = this.file;
    if (!f) return;
    if (hit.box) {
      if (!this.startBox(hit.box.id)) return;
      f.box?.ed.select(hit.start, hit.end);
    } else if (!this.pickPlace(hit)) return;
    this.focus();
    this.changed('selection');
  }

  /** Promote or demote a heading picked in the Navigation pane, with the headings under it. */
  private navLevel(para: number, op: 'promote' | 'demote'): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    f.ed.update(changeLevel(f.t, { ...newOutline(), collapsed: [para] }, para, para, op), op === 'promote' ? 'Promote' : 'Demote');
  }

  /** Delete a heading with everything under it (the Navigation pane's right-click menu). */
  private navDelete(para: number): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const levels = levelsOf(f.t);
    const end = subtreeEnd(levels, para);
    const text = f.ed.text;
    let a = paraRange(text, para).start;
    let b = end < levels.length ? paraRange(text, end).start : text.length;
    // the last paragraphs: the break before them goes instead
    if (end >= levels.length && a > 0) { a -= 1; b = text.length; }
    f.ed.select(a, b);
    f.ed.replaceSelection([], undefined, 'Delete Heading');
  }

  /** Shade the cell typed into (or the whole table picked) with a colour, or take the shading off. */
  shade(fill: string | undefined): void {
    const tg = this.tableTarget();
    if (!tg) return;
    this.setTable(tg.id, shadeCells(tg.t, (r, c) => this.inChosen(tg, r, c), fill), 'Shading');
  }

  /** Set the width of the column of the cell typed into (or of every column of a picked table). */
  setColumnWidthOf(w: number): void {
    const tg = this.tableTarget();
    if (!tg || !(w > 0)) return;
    let t = tg.t;
    if (this.file?.box?.cell) t = setColumnWidth(t, tg.c, w);
    else t = { ...t, cols: t.cols.map(() => Math.max(4, w)) };
    this.setTable(tg.id, t, 'Column Width');
  }

  /** Line up the text of the column of the cell typed into (or every column of a picked table). */
  alignColumn(a: 'left' | 'center' | 'right'): void {
    const tg = this.tableTarget();
    if (!tg) return;
    let t = tg.t;
    if (this.file?.box?.cell) t = setColumnAlign(t, tg.c, a, 'left');
    else for (let c = 0; c < t.cols.length; c++) t = setColumnAlign(t, c, a, 'left');
    this.setTable(tg.id, t, 'Column Alignment');
  }

  /** Is there something for Undo (or Redo) to take back, in the cell being typed in or the document. */
  canUndo(redo = false): boolean {
    const f = this.file;
    if (!f) return false;
    const has = (ed: { canUndo: boolean; canRedo: boolean }) => (redo ? ed.canRedo : ed.canUndo);
    return has(this.ed) || (!!f.box && has(f.ed));
  }

  /**
   * Undo and Redo: in a table cell, text box or note, its typing first, then the document's
   * changes (rows added, the text box or note put in).
   */
  /** A header or footer whose opening Undo took back (nothing typed in it), for Redo to open again. */
  private hfRedo: { page: number; kind: 'header' | 'footer'; step: object | undefined } | null = null;

  private undo(redo: boolean): void {
    // a change still waiting in the chart pane goes onto the page first, so Undo takes it back as
    // one step and it can't land after the Undo and take Redo away (Ctrl+Z here and the History
    // list don't pass through the app's own Undo, which does the same)
    flushChartPaneNow();
    this.undoStep(redo);
    this.stepMoved();
    // (and what the pane shows is the chart as it is now)
    reloadChartPaneNow();
  }

  private undoStep(redo: boolean): void {
    const f = this.file!;
    const b = f.box;
    // Redo after Undo closed a header or footer opened for typing: it is opened again
    const again = redo && !b ? this.hfRedo : null;
    this.hfRedo = null;
    if (again && f.ed.nextRedo === again.step) {
      // (opened anew: closed with nothing typed, it is again as it was)
      if (!this.startHf(again.page, again.kind)) this.changed('selection');
      return;
    }
    // (a step of the document made after the box's typing, a figure resized or a chart changed, is taken back first)
    const over = !redo && f.stepOverBox && f.ed.canUndo;
    if (b && (over || !(redo ? b.ed.canRedo : b.ed.canUndo))) {
      const { id, cell } = b;
      // a header or footer opened and never typed into: Undo takes back the opening, and only that
      // (one opened again after a change made meanwhile was open already: the change is taken back)
      const untouched = !redo && b.hf && !b.again && !b.ed.canRedo ? { page: b.hf.page, kind: b.hf.kind, top: f.ed.lastStep } : null;
      f.endBox(!redo && !b.again);
      if (untouched && f.ed.lastStep !== untouched.top) {
        this.hfRedo = { page: untouched.page, kind: untouched.kind, step: f.ed.nextRedo };
        this.changed('selection');
        this.updateRibbon();
        return;
      }
      // (the Table tab stays up while the cell is left and gone back into)
      this.keepTableTab = !!cell;
      try { if (redo) f.ed.redo(); else f.ed.undo(); } finally { this.keepTableTab = false; }
      const o = f.t.objects[id];
      // (its row or column gone with the change: the cell nearest it)
      if (cell && o?.kind === 'table' && f.layout().tables.has(id)) {
        const at = coveringCell(o.table, Math.min(cell.r, o.table.rows.length - 1), Math.min(cell.c, o.table.cols.length - 1));
        this.startCell(id, at.r, at.c);
      } else if (!over || !usedObjects(f.t).has(id) || !this.startBox(id)) this.changed('selection');
      return;
    }
    if (redo) this.ed.redo(); else this.ed.undo();
  }

  /** What a box opened from a ribbon list sits under: the list's gallery button (the list itself is hidden). */
  private ribbonAnchor(sel: string): HTMLElement | null {
    const el = this.ribbon.querySelector<HTMLElement>(sel);
    return el?.closest<HTMLElement>('.rb-fly')?.querySelector<HTMLElement>(':scope > .rb-fly-btn') ?? el;
  }

  /**
   * Stop typing into the text box (`then` true: and pick the box, as Escape does in Word; 'beside':
   * the document's caret goes after the box's own character, for a command that leaves the box to
   * work where it is, not wherever the caret last was in the text).
   */
  private stopBox(then: boolean | 'beside' = false): void {
    const f = this.file;
    this.cellRange = null;
    if (!f?.box) return;
    // leaving a header or footer: the window stays on the page scrolled to, not back at the text's caret
    if (f.box.hf) { const b = f.box; this.stayPut(() => { if (f.box === b) this.stopBoxNow(f, then); }); return; }
    this.stopBoxNow(f, then);
  }

  private stopBoxNow(f: DocFile, then: boolean | 'beside'): void {
    if (!f.box) return;
    const beside = then === 'beside' && !f.box.hf;
    const id = beside ? this.inTextHolding(f.box.id) : f.box.id;
    // (the word being typed is finished as if a space had been typed)
    finishTyped(f.box.ed);
    f.endBox();
    if (then === true || beside) {
      const at = objectOffsets(f.t.runs).get(id);
      // a footnote goes back to its number in the text (Word's Shift+F5)
      if (at !== undefined && f.t.objects[id]?.kind === 'note') {
        f.ed.setCaret(at + 1);
        // what is typed after the number isn't raised like it
        f.ed.setStyle({ sup: undefined });
      }
      // (one numbered in a table's cell: to its number there)
      else if (at === undefined && f.t.objects[id]?.kind === 'note') {
        const cell = cellHolding(f.t, id), tb = cell ? f.t.objects[cell.id] : undefined;
        const from = cell && tb?.kind === 'table' ? objectOffsets(tb.table.rows[cell.r][cell.c].runs).get(id) : undefined;
        if (cell && from !== undefined && this.startCell(cell.id, cell.r, cell.c)) { f.textEd.setCaret(from + 1); f.textEd.setStyle({ sup: undefined }); }
      }
      else if (at !== undefined && beside) f.ed.setCaret(at + 1);
      else if (at !== undefined) f.ed.select(at, at + 1);
    }
    this.changed('selection');
  }

  /** The object in the document's own text that holds this one (a table in another table's cell, a note in a cell): itself when it is there. */
  private inTextHolding(id: number): number {
    const t = this.file!.t;
    const top = objectOffsets(t.runs);
    const seen = new Set<number>();
    for (let x = id; !seen.has(x);) {
      if (top.has(x)) return x;
      seen.add(x);
      const holder = cellHolding(t, x)?.id ?? Object.entries(t.objects).find(([, o]) => (o.kind === 'textbox' || o.kind === 'note') && o.runs.some((r) => r.obj === x))?.[0];
      if (holder === undefined) break;
      x = Number(holder);
    }
    return id;
  }

  // ---------------------------------------------------------------- showing a tab

  /** A document tab came to the front (or null: another kind of tab). */
  /** An SI project changed (or was opened or closed): the linked document's labels, pages and panel follow it. */
  siChanged(path: string | null): void {
    // (documents not shown now follow it when they are next shown)
    this.siTick++;
    const f = this.file;
    // (the path as the project's tab spells it may differ from the link's: C:\SI against c:/si)
    if (!f?.t.siLink || (path !== null && !samePath(f.t.siLink.path, path))) return;
    this.siSeen.set(f, this.siTick);
    this.siPanel.forget();
    void this.siUi.update(false, false, true).then(() => this.siPanel.refresh());
  }

  /** figures.loadTick when each document was last laid out for its figures' pictures (show). */
  private loadSeen = new WeakMap<DocFile, number>();

  show(tab: Tab | null): void {
    // (the Word Count, Thesaurus and Editor panes are about the document they were opened over)
    if (this.tab && this.tab !== tab) { this.leave(); this.figureOffer.leave(); this.proofing.close(); }
    this.tab?.document?.endBox();
    if (this.tab !== tab) for (const i of this.inks.values()) i.clear();
    this.tab = tab;
    const f = tab?.document ?? null;
    for (const v of this.views) v.file = f;
    if (!f) {
      const msi = document.getElementById('msi-section');
      if (msi) msi.hidden = true;
      if (this.blink) { clearInterval(this.blink); this.blink = null; }
      this.panel.closeBoxes();
      this.arranging.closePane();
      this.fontBox?.close();
      this.stylesPane.close();
      this.ruler.shown = false;
      this.comments.update();
      return;
    }
    f.listener = (kind) => this.changed(kind);
    // a picture in a figure loaded while this document wasn't shown: its figures measured again
    // (counted from when it was made if never shown; only a document with figures is measured again)
    if (this.figuresStale(f)) f.relayout();
    this.loadSeen.set(f, figures.loadTick);
    // the SI changed while this document wasn't shown (or it was just opened): its labels and pages follow it now
    if (f.t.siLink && this.siSeen.get(f) !== this.siTick) {
      this.siSeen.set(f, this.siTick);
      this.siPanel.forget();
      void this.siUi.update(false, false, true).then(() => { if (this.file === f) this.siPanel.refresh(); });
    }
    this.siPanel.refresh();
    f.onRefused = () => {
      this.indexes.refused(f);
      // (a command that left a cell, box, note or header first, maybe to ask something: back in it once it is done)
      queueMicrotask(() => this.goBack(true));
    };
    // chemistry as it's typed: CH2Cl2 becomes a formula, -> an arrow… (Edit > Typing and Spelling)
    f.ed.onTyped = (typed) => afterTyping(f.ed, typed);
    const st = tab!.sheetState as DocPlace | null;
    // each tab (each window of a document) has its own view of it
    f.view = st?.screen ?? PRINT_VIEW;
    this.activate(this.views[0]);
    this.view.perRow = st?.perRow ?? 1;
    this.view.sideways = st?.sideways ?? false;
    this.setSplit(!!st?.split && f.view.kind !== 'read');
    this.view.resize();
    if (st) {
      this.view.zoom = st.zoom;
      this.view.sizeSpace();
      this.view.scroller.scrollTop = st.top;
      this.view.scroller.scrollLeft = st.left;
      if (this.split && st.split) {
        const v = this.split.view;
        v.zoom = st.split.zoom;
        v.sizeSpace();
        v.scroller.scrollTop = st.split.top;
        v.scroller.scrollLeft = st.split.left;
      }
    } else if (this.view.scroller.clientWidth < f.layout().pageW * ACTUAL + 48) this.view.fitWidth();
    else this.view.setZoom(ACTUAL);
    // (a document not shown before starts at its top, not where the one before it was scrolled to)
    if (!st) this.view.scroller.scrollTop = 0;
    this.paraCountWas = paraCount(f.ed.text);
    this.foldsText = f.t;
    this.showViewKind();
    if (f.view.kind === 'read') this.startReading(st?.readPage);
    // a document opened with structures that aren't figures: offer to make them figures (once)
    if (!st) this.figureOffer.opened(f);
    this.blink ??= setInterval(() => {
      // (the page is gone: a test's window was torn down while the timer was still running)
      if (typeof document === 'undefined') { if (this.blink) clearInterval(this.blink); this.blink = null; return; }
      // no caret to blink (Read Mode, text selected, typing elsewhere): no need to paint the pages
      // again, after one last time to take a caret that showed off
      if (!this.caretCanShow()) {
        if (this.blinkIdle) return;
        this.blinkIdle = true;
        this.caretOn = true;
      } else {
        this.blinkIdle = false;
        this.caretOn = !this.caretOn;
      }
      this.redraw();
    }, 530);
    this.changed('selection');
    focusWhenShown(() => this.focus());
  }

  /** Before another tab shows: keep the zoom and scroll. */
  leave(): void {
    const t = this.tab;
    if (!t?.document) return;
    const main = this.views[0], sp = this.split?.view;
    const was = this.readWas;
    t.sheetState = {
      zoom: was?.zoom ?? main.zoom, top: main.scroller.scrollTop, left: main.scroller.scrollLeft,
      screen: t.document.view, perRow: was?.perRow ?? main.perRow, sideways: was?.sideways ?? main.sideways,
      split: sp ? { zoom: sp.zoom, top: sp.scroller.scrollTop, left: sp.scroller.scrollLeft } : undefined,
      ...(this.reading ? { readPage: this.readPage } : {}),
    } satisfies DocPlace;
    this.stopReading();
    // (a drag under way ends with nothing done: its button may be let go over another document, whose objects have the same numbers)
    if (this.dragging?.kind === 'offer') this.figureOffer.up();
    this.dragging = null;
    this.view.sketch = null;
    // (changed behind another tab, as by an embedded file saved in its program: unsaved all the same)
    t.document.listener = (kind) => { if (kind === 'text') this.host.changedBehind?.(t); };
    clearTimeout(this.numbersTimer);
    this.numbersTimer = 0;
    this.closeMenu();
    closeHighlightMenu();
    this.notes.clear();
    this.finder.close(false);
  }

  focus(): void {
    // (not while a structure is drawn in place: the keys are the drawing tools')
    if (this.file && !this.inPlace) this.ta.focus({ preventScroll: true });
  }

  /**
   * A picture in a figure loaded since the document was last laid out (while it wasn't showing, or a
   * canvas beside it had the keys), so its figures need measuring again; counted from when it was made if never shown.
   */
  figuresStale(f: DocFile | null = this.file): boolean {
    if (!f) return false;
    return (this.loadSeen.get(f) ?? f.figuresTick) !== figures.loadTick && Object.values(f.t.objects).some((o) => o.kind === 'drawing');
  }

  /** Fonts finished loading: measure again. */
  fontsChanged(): void {
    this.file?.relayout();
    if (this.file) this.loadSeen.set(this.file, figures.loadTick);
    this.sizeSpaces();
    this.redraw();
  }

  // ---------------------------------------------------------------- changes

  /** Draft, Web Layout and Outline: the printed page numbers shown there, brought up to date once typing stops. */
  private numbersTimer = 0;

  private numbersSoon(kind: 'text' | 'selection'): void {
    const f = this.file;
    if (!f?.numbersOld || (kind === 'selection' && this.numbersTimer)) return;
    clearTimeout(this.numbersTimer);
    this.numbersTimer = window.setTimeout(() => {
      this.numbersTimer = 0;
      if (this.file !== f || typeof document === 'undefined') return;
      f.freshNumbers();
      this.redraw();
    }, NUMBERS_MS);
  }

  private changed(kind: 'text' | 'selection'): void {
    const f = this.file;
    if (!f) return;
    // the chart pane closes when its chart was taken out of the text (Delete, Cut, Undo, Redo)
    if (kind === 'text') checkChartPaneNow();
    // the Linked SI panel follows the text (soon after typing stops)
    if (kind === 'text' && (f.t.siLink || document.getElementById('msi-section')?.hidden === false)) this.siPanel.refresh(700);
    // text with similar formatting stays selected until the caret moves or the text changes another way
    if (this.similar && (this.similar.t !== f.t || f.ed.start !== this.similar.at[0] || f.ed.end !== this.similar.at[1])) this.similar = null;
    // the text box being typed into was taken away (Undo, Cut)
    if (f.box?.hf) {
      const at = f.box.hf;
      if (!f.layout().pages[at.page] || sectionsOf(f.t).length <= at.section) f.endBox();
    } else if (f.box) {
      const bo = f.t.objects[f.box.id];
      const cell = f.box.cell;
      const ok = cell ? bo?.kind === 'table' && !!bo.table.rows[cell.r]?.[cell.c] && !isCovered(bo.table, cell.r, cell.c) : bo?.kind === 'textbox' || bo?.kind === 'note';
      if (!ok) f.endBox();
    }
    this.caretOn = true;
    if (kind === 'text') { this.keepFolds(); this.showTyped(); for (const i of this.inks.values()) i.update(); }
    this.numbersSoon(kind);
    // figures previewed: where the structures are now
    this.figureOffer.edited();
    // Outline: off text folded out of sight (this comes back here once moved)
    if (this.snapShown()) {
      if (kind === 'text') { this.sizeSpaces(); this.host.changed(); }
      return;
    }
    if (kind === 'text') {
      this.sizeSpaces();
      this.host.changed();
      if (this.finder.open) this.finder.refresh();
    } else if (this.finder.open) this.finder.showCount();
    if (kind === 'text' || !this.ed.composing) this.syncInput();
    this.revealCaret();
    this.placeInput();
    this.updateRibbon();
    this.panel.update();
    this.comments.followCaret();
    this.comments.update();
    this.updateOutlineRibbon();
    this.ruler.update();
    this.stylesPane.refresh();
    this.nav.refresh();
    if (this.arranging.paneOpen) this.arranging.refresh();
    this.redraw();
  }

  /** Keep the caret in view after it moves. */
  private revealCaret(): void {
    if (!this.file || this.dragging?.kind === 'resize' || this.holdView) return;
    const c = this.ed.caret();
    this.view.reveal({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
  }

  /** The hidden text field sits at the caret, so an input method's word list shows there. */
  private placeInput(): void {
    if (!this.file) return;
    const c = this.ed.caret();
    const p = this.view.toScreen(c.x, c.y1);
    this.ta.style.left = `${p.x}px`;
    this.ta.style.top = `${p.y}px`;
    this.ta.style.height = `${Math.max(8, (c.y2 - c.y1) * this.view.zoom)}px`;
  }

  /** The figure picked on its own (a selection of just its character), if any. */
  pickedObject(): number | null {
    const f = this.file;
    if (!f) return null;
    // a structure or picture in a table cell is picked in the cell's text
    const ed = f.textEd;
    if (ed.end - ed.start !== 1) return null;
    const runs = rt.sliceRuns(ed.t.runs, ed.start, ed.end);
    const id = runs[0]?.obj;
    const o = id !== undefined ? f.t.objects[id] : undefined;
    return o && (o.kind === 'drawing' || o.kind === 'picture' || o.kind === 'textbox') ? id! : null;
  }

  /** The caret blinks: not in Read Mode, with text selected, or with the typing field not focused. */
  private caretCanShow(): boolean {
    const f = this.file;
    if (!f || f.view.kind === 'read' || document.activeElement !== this.ta) return false;
    const ed = f.box?.ed ?? f.ed;
    return ed.collapsed || ed.composing !== null;
  }
  /** The blink found no caret to show and has stopped painting. */
  private blinkIdle = false;

  private overlay(pane: DocView = this.view): Overlay {
    const f = this.file;
    if (!f) return { selection: null, caret: null, squiggles: [], picked: null, found: [], framed: null };
    const ov = this.overlayNow(f);
    // the caret shows in the pane being worked in, and not in Read Mode
    if (pane !== this.view || f.view.kind === 'read') ov.caret = null;
    if (f.view.kind === 'read') { ov.squiggles = []; delete ov.cellSquiggles; delete ov.boxSquiggles; }
    return ov;
  }

  private overlayNow(f: DocFile): Overlay {
    const d = this.dragging;
    // (a column's border shows where it would go, on top of the rest)
    const ov = this.overlayOf(f);
    if (d?.kind === 'column' && d.moved) ov.columnEdge = { id: d.edge.id, x: d.edge.x + d.dx };
    return ov;
  }

  private overlayOf(f: DocFile): Overlay {
    if (f.box?.hf) {
      // typing into a header or footer: its caret and selection, the page's text faded
      const ed = f.box.ed;
      const showCaret = this.caretOn && (ed.collapsed || ed.composing !== null) && document.activeElement === this.ta;
      const picked = this.pickedObject();
      return {
        selection: null, caret: showCaret ? ed.caret() : null, squiggles: [], picked, framed: null,
        found: [],
        hf: { page: f.box.hf.page, kind: f.box.hf.kind, selection: ed.collapsed || ed.composing || picked !== null ? [] : selectionRects(ed.layout(), ed.start, ed.end), showText: this.hfShowText },
      };
    }
    if (f.box) {
      // typing into a text box: its caret and selection
      const ed = f.box.ed;
      const showCaret = this.caretOn && (ed.collapsed || ed.composing !== null) && document.activeElement === this.ta;
      const lay = ed.layout();
      const picked = this.pickedObject();
      return {
        selection: null, caret: showCaret ? ed.caret() : null, picked, framed: null,
        ...(ed.composing === null ? this.squiggles(f) : { squiggles: [] }),
        ...this.foundNow(f),
        editing: { id: f.box.id, cell: !!f.box.cell, selection: ed.collapsed || ed.composing || picked !== null || this.rangeNow() ? [] : selectionRects(lay, ed.start, ed.end) },
        cells: this.rangeNow() ? this.cellRange : null,
      };
    }
    const ed = f.ed;
    const picked = this.pickedObject();
    const framed = this.pickedField('bib')?.id ?? this.pickedField('toc')?.id ?? this.pickedField('tof')?.id ?? this.pickedField('index')?.id ?? this.pickedField('toa')?.id ?? this.pickedTable();
    const showCaret = this.caretOn && (ed.collapsed || ed.composing !== null) && document.activeElement === this.ta;
    const c = showCaret ? ed.caret() : null;
    return {
      selection: !ed.collapsed && picked === null && framed === null && !ed.composing ? [ed.start, ed.end] : null,
      caret: c,
      ...(ed.composing === null ? this.squiggles(f) : { squiggles: [] }),
      picked,
      ...this.foundNow(f),
      framed,
      comments: this.comments.shading(),
      ...(this.similar ? { also: this.similar.ranges } : {}),
    };
  }

  // ---------------------------------------------------------------- Select and Go To

  /** Home > Select > Select Text with Similar Formatting: every stretch that looks like the text at the caret, until the caret moves. */
  private similar: { t: DocText; ranges: [number, number][]; at: [number, number] } | null = null;

  private selectSimilar(): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const ed = f.ed;
    const paras = fitParas(f.t.paras, paraCount(ed.text));
    const ranges = similarRanges(f.t.runs, ed.start, (p) => { const st = styleOf(f.t, paras[p]); return { font: st.font, size: st.size }; }, !ed.collapsed);
    if (!ranges.length) { this.host.flash('There is no text here to match.'); return; }
    ed.select(ranges[0][0], ranges[0][1]);
    this.similar = { t: f.t, ranges, at: [ed.start, ed.end] };
    this.updateStatus();
    this.host.flash(`${ranges.length} place${ranges.length === 1 ? '' : 's'} with this formatting selected: bold, italic, the font, size, color, highlight or a style now changes them all.`, 6000);
    this.redraw();
  }

  /** A text formatting change for every stretch of text with similar formatting. True when it was done here. */
  private applySimilar(cmd: string, patch?: Partial<rt.RunStyle>): boolean {
    const f = this.file;
    const sim = this.similar;
    if (!f || !sim || sim.t !== f.t || f.box) return false;
    const toggles: Record<string, rt.Toggle> = { 'doc-bold': 'bold', 'doc-italic': 'italic', 'doc-underline': 'underline', 'doc-strike': 'strike', 'doc-sub': 'sub', 'doc-sup': 'sup', 'doc-small-caps': 'smallCaps', 'doc-all-caps': 'allCaps' };
    const styles: Record<string, string> = { 'style-normal': 'Normal', 'style-title': 'Title', 'style-h1': 'Heading1', 'style-h2': 'Heading2', 'style-h3': 'Heading3', 'style-caption': 'Caption' };
    let t = f.t;
    const styled = (p: Partial<rt.RunStyle>): DocText => {
      const runs = rt.applyStyles(f.t.runs, sim.ranges.map(([start, end]) => ({ start, end, patch: p })));
      // (a formatting change while changes are tracked, as on one selection)
      const who = trackingFormatting() ? f.ed.track?.() : null;
      return { ...f.t, runs: who ? trackFormattingIn(f.t.runs, runs, sim.ranges, who) : runs };
    };
    if (patch) t = styled(patch);
    else if (toggles[cmd]) t = styled(rt.togglePatch(rt.commonStyle(t.runs, sim.ranges[0][0], sim.ranges[0][1]), toggles[cmd]));
    else if (styles[cmd] || cmd.startsWith('style-id:')) {
      const id = styles[cmd] ?? cmd.slice(9);
      t = withStyle(t, id);
      const done = new Set<number>();
      // (a line after a line break takes the style with the rest of its paragraph)
      for (const [a] of sim.ranges) { const p = paraAt(f.ed.text, a); if (!done.has(p)) { const [x, y] = wholeLines(f.t, p, p); for (let q = x; q <= y; q++) done.add(q); t = setParaStyle(t, x, y, id); } }
    } else return false;
    const ranges = sim.ranges;
    // (tracked as formatting by hand is: each place's look before kept, to accept or reject)
    const who = trackingFormatting() ? f.ed.track?.() : null;
    if (who && t.runs !== f.t.runs) t = { ...t, runs: trackFormattingIn(f.t.runs, t.runs, ranges, who) };
    f.ed.update(t, 'Format');
    this.similar = { t: f.t, ranges, at: [f.ed.start, f.ed.end] };
    // (counted again: the change let go of the selection, and the count was the caret's)
    this.updateStatus();
    this.redraw();
    return true;
  }

  /** Text formatting from the ribbon's font, size and colour boxes: for the similar text when that is selected. */
  private setTextStyle(patch: Partial<rt.RunStyle>): void {
    if (this.onBlock((ed) => ed.setStyle(patch))) return;
    if (!this.applySimilar('', patch)) this.ed.setStyle(patch);
  }

  /** Home ▸ Paste ▾: Word's paste options that a document here has. */
  private pasteMenu(x: number, y: number): void {
    const run: Record<string, () => void> = {
      'paste-keep': () => void this.paste(null),
      'paste-text-only': () => { this.plainPaste = true; void this.paste(null); },
      'paste-object': () => { this.run('paste-object'); },
      'paste-smiles': () => { this.host.command('paste-smiles'); },
    };
    popupMenu(x, y, wordPasteChoices('document', { object: !!this.host.clipboardObject }).map((c) => (c ? [c.label, run[c.cmd], c.enabled] : null)));
  }

  /** The picture selected that Picture Format works on (not a chart or an embedded object), or null with the reason said. */
  private formatTarget(): number | null {
    const f = this.file;
    const id = this.arranging.onRibbon();
    const o = id !== null && f ? f.t.objects[id] : undefined;
    if (id === null || o?.kind !== 'picture' || o.chart || o.embed) {
      this.host.flash(o?.kind === 'picture' && o.embed ? 'An embedded object shows its program\'s picture: change it by opening the object.' : 'Click a picture first.');
      return null;
    }
    return id;
  }

  /** Change some of a picture's display settings and its crop: one step of Undo. */
  setPictureFx(id: number, patch: Partial<PictureFx>, crop?: { crop: { l: number; t: number; r: number; b: number } | undefined; h?: number }, kind = 'Picture Format'): void {
    const f = this.file;
    const cur = f?.t.objects[id];
    if (!f || cur?.kind !== 'picture') return;
    const next: DocObject = { ...cur, fx: withFx(cur.fx, patch) };
    if (!next.fx) delete next.fx;
    if (crop) {
      const c = crop.crop;
      if (c && (c.l || c.t || c.r || c.b)) next.crop = c; else delete next.crop;
      if (crop.h !== undefined) next.h = crop.h;
    }
    if (JSON.stringify(next) === JSON.stringify(cur)) return;
    this.putObject(id, next, kind);
  }

  /** Crop ▾: the largest centered part of the picture with these proportions (null: the whole picture), keeping its width. */
  private async cropPicture(id: number, aspect: number | null): Promise<void> {
    const f = this.file;
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'picture') return;
    let img: HTMLImageElement;
    try { img = await loadImage(o.src); } catch { this.host.flash('The picture could not be read to crop it.'); return; }
    if (this.file !== f) return;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    if (!(iw > 0 && ih > 0)) return;
    const a = aspect ?? iw / ih;
    this.setPictureFx(id, {}, { crop: aspect === null ? undefined : aspectCrop(iw, ih, a), h: Math.round((o.w / a) * 100) / 100 }, 'Crop');
  }

  /** Picture Format ▸ Corrections, Color, Transparency or Crop ▾, as Word has them. */
  private pictureMenu(which: 'corrections' | 'color' | 'transparency' | 'crop', x: number, y: number): void {
    const id = this.formatTarget();
    if (id === null) return;
    const o = this.file!.t.objects[id];
    if (o?.kind !== 'picture') return;
    const fx = o.fx ?? {};
    const near = (a: number | undefined, b: number) => Math.abs((a ?? 0) - b) < 1e-3;
    const mark = (on: boolean, label: string) => (on ? `✓ ${label}` : label);
    const more = (label: string): [string, () => void] => [label, () => void this.formatPicture(id)];
    type Item = [string, () => void, boolean?] | null;
    let items: Item[];
    if (which === 'corrections') {
      items = [
        ...SHARPEN_STEPS.map((v): Item => [mark(near(fx.sharpen, v), v < 0 ? `Soften: ${pct(-v).slice(1)}` : v > 0 ? `Sharpen: ${pct(v).slice(1)}` : 'Sharpen: 0%'), () => this.setPictureFx(id, { sharpen: v })]),
        null,
        ...BRIGHTNESS_STEPS.map((v): Item => [mark(near(fx.bright, v), `Brightness: ${pct(v)}`), () => this.setPictureFx(id, { bright: v })]),
        null,
        ...CONTRAST_STEPS.map((v): Item => [mark(near(fx.contrast, v), `Contrast: ${pct(v)}`), () => this.setPictureFx(id, { contrast: v })]),
        null,
        more('Picture Corrections Options…'),
      ];
    } else if (which === 'color') {
      items = [
        ...RECOLOR_PRESETS.map(([name, r]): Item => [mark((fx.recolor?.kind ?? '') === (r?.kind ?? ''), name), () => this.setPictureFx(id, { recolor: r })]),
        null,
        more('Picture Color Options…'),
      ];
    } else if (which === 'transparency') {
      items = [
        ...TRANSPARENCY_STEPS.map((v): Item => [mark(near(fx.alpha, v), `Transparency: ${pct(v).replace('+', '')}`), () => this.setPictureFx(id, { alpha: v })]),
        null,
        more('Picture Transparency Options…'),
      ];
    } else {
      items = [
        ['Whole Picture', () => void this.cropPicture(id, null)],
        null,
        ...CROP_ASPECTS.map(([name, a]): Item => [`Aspect Ratio ${name}`, () => void this.cropPicture(id, a)]),
        null,
        ...pictureShapesWith(fx.shape).filter((p, i) => i < 4 || p.prst === fx.shape).map((p): Item => [mark((fx.shape ?? 'rect') === p.prst, `Crop to Shape: ${titleCase(p.name)}`), () => this.setPictureFx(id, { shape: p.prst === 'rect' ? undefined : p.prst })]),
        null,
        more('Crop Options…'),
      ];
    }
    popupMenu(x, y, items);
  }

  /** The ribbon's menus that open under their buttons. */
  private ribbonMenus(b: HTMLElement): Record<string, (x: number, y: number) => void> {
    return {
      'para-borders': (x, y) => this.paragraphs.bordersMenu(x, y),
      'quick-parts': (x, y) => this.inserts.quickPartsMenu(x, y),
      'hf-header': (x, y) => this.hfGallery('header', x, y),
      'hf-footer': (x, y) => this.hfGallery('footer', x, y),
      'hf-numbers': (x, y) => this.hfNumberMenu(x, y),
      'hf-info': (x, y) => this.hfInfoMenu(x, y),
      'doc-select': (x, y) => this.selectMenu(x, y),
      'paste-menu': (x, y) => this.pasteMenu(x, y),
      'pic-corrections': (x, y) => this.pictureMenu('corrections', x, y),
      'pic-color': (x, y) => this.pictureMenu('color', x, y),
      'pic-transparency': (x, y) => this.pictureMenu('transparency', x, y),
      'pic-crop': (x, y) => this.pictureMenu('crop', x, y),
      'show-markup': (x, y) => this.showMarkupMenu(x, y),
      'arrange-position': (x, y) => this.arranging.positionMenu(x, y),
      'arrange-rotate': (x, y) => this.arranging.rotateMenu(x, y),
      'arrange-forward': (x, y) => this.arranging.orderMenu(x, y, true),
      'arrange-backward': (x, y) => this.arranging.orderMenu(x, y, false),
      'arrange-group': (x, y) => this.arranging.groupMenu(x, y, b),
      'make-editable-menu': (x, y) => this.makeEditableMenu(x, y),
      'original-pictures-menu': (x, y) => this.originalPicturesMenu(x, y),
    };
  }

  /** The ribbon button whose menu is open (while one is, pointing at another menu button opens its menu, as a menu bar does). */
  private ribbonMenuFrom: HTMLElement | null = null;

  /** Open a ribbon button's menu under it; false when the button has none. */
  private ribbonMenu(cmd: string, b: HTMLElement): boolean {
    const open = this.ribbonMenus(b)[cmd];
    if (!open || !this.file) return false;
    const br = b.getBoundingClientRect();
    // in a group dropped down from a narrow ribbon its buttons are a menu's items: theirs opens beside
    // the group, as a submenu does, clear of the group's other buttons
    const pop = b.closest('.rb-popped')?.querySelector(':scope > .rb-row')?.getBoundingClientRect();
    if (pop) open(pop.right + 2, br.top);
    else open(br.left, br.bottom + 2);
    const m = document.querySelector<HTMLElement>('.popup-menu');
    // no room on the right (it was kept inside the window, over the group): on the left, else below it
    const mr = m?.getBoundingClientRect();
    if (m && mr && pop && mr.left < pop.right && mr.right > pop.left) {
      if (pop.left - mr.width - 2 >= 4) m.style.left = `${pop.left - mr.width - 2}px`;
      else m.style.top = `${Math.max(4, Math.min(pop.bottom + 2, innerHeight - mr.height - 4))}px`;
    }
    this.ribbonMenuFrom = m ? b : null;
    return true;
  }

  /** Home > Select: Select All, Select Text with Similar Formatting, and the Selection Pane. */
  private selectMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Select All (Ctrl+A)', () => { this.run('select-all'); }],
      ['Select Text with Similar Formatting', () => this.selectSimilar()],
      ['Selection Pane…', () => this.arranging.selectionPane()],
      null,
      ['Go To… (Ctrl+G)', () => { this.run('doc-go-to'); }],
    ]);
  }

  /** Review > Show Markup: which changes are marked, whose, and whether formatting is tracked. */
  private showMarkupMenu(x: number, y: number): void {
    const f = this.file;
    if (!f) return;
    const v = f.review;
    const tick = (on: boolean, label: string) => `${on ? '✓' : '\u2003'} ${label}`;
    const set = (patch: Partial<ReviewView>) => { f.review = { ...f.review, ...patch }; this.view.paint(); this.siPanel.refresh(); };
    const people = reviewers(f.t);
    const hidden = v.hidden ?? [];
    popupMenu(x, y, [
      [tick(v.insDel !== false, 'Insertions and Deletions'), () => set({ insDel: v.insDel === false })],
      [tick(v.formatting !== false, 'Formatting'), () => set({ formatting: v.formatting === false })],
      null,
      [tick(!hidden.length, 'All Reviewers'), () => set({ hidden: hidden.length ? [] : people })],
      ...people.map((p): [string, () => void] => [tick(!hidden.includes(p), p || 'Unknown'), () => set({ hidden: hidden.includes(p) ? hidden.filter((h) => h !== p) : [...hidden, p] })]),
      null,
      [tick(trackingFormatting(), 'Track Formatting Changes'), () => { setTrackFormatting(!trackingFormatting()); this.host.flash(trackingFormatting() ? 'Formatting changes will be tracked (bold, fonts, sizes, colors).' : 'Formatting changes won\'t be tracked; only text typed and deleted.'); }],
    ]);
  }

  /** Home > Find > Go To (Ctrl+G, F5): a page, section, line, bookmark, comment, note, field, table, picture, equation or heading. */
  private goToKind: GoToKind = 'page';
  private async goToDialog(): Promise<void> {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const marks = bookmarksOf(f.t).filter((b) => !b.name.startsWith('_')).map((b) => b.name);
    const got = await ask('Go To', [
      { name: 'what', label: 'Go to what', value: this.goToKind, options: GO_TO_KINDS.map(([v, label]) => ({ value: v, label })) },
      { name: 'n', label: 'Enter a number or name', value: '', placeholder: '3, +1 (the next), −2, or a bookmark\'s name', suggestions: marks },
    ], { ok: 'Go To', note: 'Enter a number to jump directly, or use + and − to move forward or backward from the cursor (+ alone moves to the next item). Bookmarks jump by name.' });
    this.focus();
    if (!got || this.file !== f) return;
    const kind = got.what as GoToKind;
    this.goToKind = kind;
    if (kind === 'bookmark' && bookmarkInner(f.t, got.n.trim()) && this.goToPlace(`#${got.n.trim()}`)) { this.left = null; return; }
    const at = goToOffset(kind, kind === 'bookmark' ? got.n : got.n.replace('−', '-'), f.t, f.layout(), f.ed.start);
    const name = GO_TO_KINDS.find(([k]) => k === kind)?.[1].toLowerCase() ?? kind;
    if (at === null) { this.host.flash(kind === 'bookmark' ? `There is no bookmark called ${got.n.trim()}.` : `There is no such ${name} in this document.`); return; }
    // (gone to, even where the cursor of the text was already: not back into the cell or header it was asked from)
    this.left = null;
    f.ed.setCaret(at);
    const c = f.ed.caret();
    this.view.revealTop({ x1: c.x, y1: c.y1, x2: c.x, y2: c.y2 });
    this.changed('selection');
  }

  /** A citation or bibliography picked on its own (a selection of just its character). */
  private pickedField<K extends 'cite' | 'bib' | 'toc' | 'tof' | 'index' | 'toa' | 'note'>(kind: K): { id: number; o: Extract<DocObject, { kind: K }> } | null {
    const f = this.file;
    // (in the table cell, note or header typed into, when one is: not the text's selection from before)
    const ed = f?.textEd;
    if (!f || !ed || ed.end - ed.start !== 1) return null;
    const id = rt.sliceRuns(ed.t.runs, ed.start, ed.end)[0]?.obj;
    const o = id !== undefined ? f.t.objects[id] : undefined;
    return o?.kind === kind ? { id: id!, o: o as Extract<DocObject, { kind: K }> } : null;
  }

  // ---------------------------------------------------------------- spelling and chemistry checks

  /** Misspelled words and chemistry formatting slips (not the word being typed), paragraph by paragraph. */
  private checks(): { spell: [number, number][]; issues: Issue[] } {
    const f = this.file!;
    const sp = this.speller;
    // the word lists are read the first time there is text to check, not when the app starts
    if (!sp && (this.wanted('list').spell || this.wanted('review').spell) && !this.spellerAsked) {
      this.spellerAsked = true;
      void loadSpeller().then((got) => {
        this.speller = got;
        // (word lists that could not be read: asked for again a little later)
        if (!got) setTimeout(() => { this.spellerAsked = false; }, SPELLER_RETRY_MS);
        this.checked = null; this.redraw();
      });
    }
    if (sp && (this.dictSeen !== typingPrefs.dictionary || this.dictGiven !== sp.personal)) {
      sp.setPersonal(typingPrefs.dictionary);
      for (const w of ignored) sp.ignore(w);
      this.dictSeen = typingPrefs.dictionary;
      this.dictGiven = sp.personal;
      this.checkCache.clear();
      this.checked = null;
    }
    const style = f.t.drawingStyle, places = [this.wanted('list'), this.wanted('review')];
    const sig = JSON.stringify([places, style.warningsOff, style.textIgnored]);
    if (sig !== this.prefsSig) {
      this.prefsSig = sig;
      this.checkCache.clear();
      this.checked = null;
    }
    // (checked again from the start: a word added or ignored, or a setting changed)
    if (!this.checked) { this.cellsSeen = new WeakMap(); this.wholeChecked = null; }
    if (!this.checked || this.checked.t !== f.t) this.checked = { t: f.t, ...this.checkText(f.t.runs, true) };
    // (while a cell or text box is typed into, no word of the text is being typed)
    return f.box ? this.checked : this.typedOut(this.checked, f.ed);
  }

  /** What is looked for: the types underlined (`list`), or those Spelling & Grammar goes through (`review`), without what the document has turned off. */
  private wanted(place: WarningPlace): { spell: boolean; rules: ChemCheckRules | null } {
    const style = this.file!.t.drawingStyle;
    return { spell: slipTypeShown(SPELLING, place, style), rules: formatRules(place, style) };
  }

  /** The misspelled words and chemistry slips in a text, paragraph by paragraph (`all`: the document's own, whose paragraphs are the ones to keep). */
  private checkText(all: TextRun[], keep = false, place: WarningPlace = 'list'): { spell: [number, number][]; issues: Issue[] } {
    const sp = this.speller;
    const { spell: wantSpell, rules } = this.wanted(place), file = this.file!.t.drawingStyle;
    const leave = new Set([...ignored, ...typingPrefs.dictionary.map((w) => w.toLowerCase())]);
    const spell: [number, number][] = [];
    const issues: Issue[] = [];
    let at = 0;
    const used = new Set<string>();
    for (const runs of splitParagraphs(all)) {
      const text = runs.map((r) => r.text).join('');
      // (text tracked as deleted is not read: a word replaced is the new word alone, not "tehthe")
      const read = proofedRuns(runs, this.file?.ed.isAnchor);
      const key = (wantSpell && sp ? 's' : '') + (rules ? ISSUE_KINDS.map((k) => (rules[k] ? 1 : 0)).join('') : '') + JSON.stringify(read.runs.map((r) => [r.text, r.sub, r.sup, r.formula, r.italic]));
      let got = this.checkCache.get(key);
      if (!got) {
        const kept = read.runs.map((r) => r.text).join('');
        const looks = charLooks(read.runs);
        got = {
          spell: wantSpell && sp ? sp.misspelled(kept, (i) => looks[i]?.pos === 'sup').filter(([a, b]) => !slipIgnored(file, SPELLING, kept.slice(a, b))) : [],
          issues: rules ? findIssues(kept, (i) => looks[i] ?? { pos: 'base', italic: false }, leave, rules).filter((i) => !slipIgnored(file, FORMAT_TYPE[i.kind], kept.slice(i.start, i.end))) : [],
        };
        this.checkCache.set(key, got);
      }
      used.add(key);
      // (back to places in the paragraph with its deleted text)
      const place = (a: number, b: number): [number, number] => { const [x, y] = proofedPlace(read.at, a, b); return [x + at, y + at]; };
      for (const [a, b] of got.spell) spell.push(place(a, b));
      for (const i of got.issues) {
        const [start, end] = place(i.start, i.end);
        issues.push({ ...i, start, end, edits: i.edits.map((e) => { const [s0, e0] = place(e.start, e.end); return { ...e, start: s0, end: e0 }; }) });
      }
      at += text.length + 1;
    }
    if (keep && this.checkCache.size > used.size * 2 + 500) for (const k of [...this.checkCache.keys()]) if (!used.has(k)) this.checkCache.delete(k);
    return { spell, issues };
  }

  /** The checks of each cell's text, kept with the text (a cell's runs are new ones only when it changes). */
  private cellsSeen = new WeakMap<TextRun[], { spell: [number, number][]; issues: Issue[] }>();

  /** The misspelled words and chemistry slips in a cell of a table, the word being typed in it left out (`all`: with it). */
  private cellChecks({ id, r, c }: CellPlace, all = false): { spell: [number, number][]; issues: Issue[] } {
    const f = this.file!;
    const o = f.t.objects[id];
    const cell = o?.kind === 'table' ? o.table.rows[r]?.[c] : undefined;
    if (!cell) return { spell: [], issues: [] };
    let got = this.cellsSeen.get(cell.runs);
    if (!got) this.cellsSeen.set(cell.runs, (got = this.checkText(cell.runs)));
    const b = f.box;
    return !all && b?.cell && b.id === id && b.cell.r === r && b.cell.c === c ? this.typedOut(got, b.ed) : got;
  }

  /** The misspelled words and chemistry slips in a text box, footnote or endnote, the word being typed in it left out (`all`: with it). */
  private boxChecks(id: number, all = false): { spell: [number, number][]; issues: Issue[] } {
    const f = this.file!, o = f.t.objects[id], b = f.box;
    if (o?.kind !== 'textbox' && o?.kind !== 'note') return { spell: [], issues: [] };
    let got = this.cellsSeen.get(o.runs);
    if (!got) this.cellsSeen.set(o.runs, (got = this.checkText(o.runs)));
    return !all && b && !b.cell && !b.hf && b.id === id ? this.typedOut(got, b.ed) : got;
  }

  /** Whether a point is on a word of a text box or shape that has a wavy underline. */
  private slipAt(id: number, p: { x: number; y: number }): boolean {
    const f = this.file!, all = f.layout(), bl = all.boxes.get(id), o = f.t.objects[id], at = all.objects.find((x) => x.id === id);
    // (a turned one's words are not under the pointer where they are laid out)
    if (!bl || !at || o?.kind !== 'textbox' || turnOf(o)?.rot) return false;
    const lay = movedLayout(bl, at.x + BOX_PAD.x, boxTextTop(o, at, bl));
    if (!onText(lay, p.x, p.y)) return false;
    const off = offsetAt(lay, p.x, p.y), { spell, issues } = this.boxChecks(id), on = (a: number, b: number) => off >= a && off <= b;
    return spell.some(([a, b]) => on(a, b)) || issues.some((i) => on(i.start, i.end));
  }

  /** The wavy underlines of the text, of the tables' cells, and of text boxes and notes. */
  private squiggles(f: DocFile): Pick<Overlay, 'squiggles' | 'cellSquiggles' | 'boxSquiggles'> {
    const squiggles: Overlay['squiggles'] = [], cellSquiggles: NonNullable<Overlay['cellSquiggles']> = [];
    const want = this.wanted('list');
    if (!want.spell && !want.rules) return { squiggles };
    const marks = (ch: { spell: [number, number][]; issues: Issue[] }) => [
      ...ch.spell.map(([start, end]) => ({ start, end, color: SELECTION_SQUIGGLE })),
      ...ch.issues.map(({ start, end }) => ({ start, end, color: FORMATTING })),
    ];
    pushAll(squiggles, marks(this.checks()));
    for (const id of f.layout().tables.keys()) {
      const o = f.t.objects[id];
      if (o?.kind !== 'table') continue;
      o.table.rows.forEach((row, r) => row.forEach((cell, c) => {
        // (what another cell covers isn't shown)
        if (!cell.runs.length || isCovered(o.table, r, c)) return;
        for (const m of marks(this.cellChecks({ id, r, c }))) cellSquiggles.push({ id, r, c, ...m });
      }));
    }
    const boxSquiggles: NonNullable<Overlay['boxSquiggles']> = [];
    for (const id of [...f.layout().boxes.keys(), ...f.layout().notes.keys()]) for (const m of marks(this.boxChecks(id))) boxSquiggles.push({ id, ...m });
    return { squiggles, cellSquiggles, boxSquiggles };
  }

  /** The checks of the document's words with those in its tables' cells (flat-text's places), kept while the text is the same. */
  private wholeChecked: { t: DocText; spell: [number, number][]; issues: Issue[] } | null = null;

  /** Every misspelled word and chemistry slip, the word being typed too, in table cells as well (for the Spelling and Grammar pane). */
  private checksAll(): { spell: [number, number][]; issues: Issue[] } {
    const f = this.file!;
    this.checks();
    const flat = flatText(f.t);
    if (!flat.cells && this.checked && JSON.stringify(this.wanted('list')) === JSON.stringify(this.wanted('review'))) return { spell: this.checked.spell, issues: this.checked.issues };
    if (this.wholeChecked?.t !== f.t) this.wholeChecked = { t: f.t, ...this.checkText(flat.runs, false, 'review') };
    return this.wholeChecked;
  }

  /** Every slip in the document's words and its tables' cells, for the Warnings list and Review Warnings (whatever is on, off or ignored). */
  slips(): Slip[] {
    const f = this.file;
    return f ? documentSlips(f.t, flatText(f.t).runs, f.ed.isAnchor) : [];
  }
  goToSlip(x: Slip): void { this.proofing.goTo(x); }
  fixSlip(x: Slip, edits: FixEdit[]): void { this.proofing.fixSlip(x, edits); }

  /** The checks without the word the caret is at the end of (it is still being typed). */
  private typedOut(checked: { spell: [number, number][]; issues: Issue[] }, ed: TextEditing): { spell: [number, number][]; issues: Issue[] } {
    const at = ed.collapsed ? ed.focus : -1;
    const typing = ([a, b]: [number, number]) => at > a && at <= b;
    return { spell: checked.spell.filter((s) => !typing(s)), issues: checked.issues.filter((i) => !typing([i.start, i.end])) };
  }

  private contextMenu(offset: number, clientX: number, clientY: number, /** The point of the page clicked, with the mouse. */ point?: { x: number; y: number }): boolean {
    this.closeMenu();
    // (the spelling and chemistry checks are not made in headers and footers, and tracked changes and comments about the document's: not offered in another box's)
    const inBox = !!this.file?.box;
    const b0 = this.file?.box;
    // (the checks first: a word just added to the dictionary, or a setting changed, is seen there)
    const inText = this.checks();
    const c = b0?.cell ? this.cellChecks({ id: b0.id, ...b0.cell }, true) : b0?.hf ? { spell: [] as [number, number][], issues: [] as Issue[] } : b0 ? this.boxChecks(b0.id, true) : inText;
    const near = (a: number, b: number) => offset >= a && offset <= b;
    const word = c.spell.find(([a, b]) => near(a, b));
    const issue = c.issues.find((i) => near(i.start, i.end));
    const ed = this.ed;
    // the same menu as the Canvas's (its size, keys and groups that open beside their row); each
    // command runs with the keys back at the caret, as before
    const items: MenuItem[] = [];
    const line = () => items.push(null);
    const atCaret = (on: () => void) => () => { this.focus(); on(); this.focus(); };
    const entry = (label: string, on: (() => void) | null, title?: string, more: { cmd?: string; checked?: boolean } = {}): MenuItem =>
      ({ label, run: on ? atCaret(on) : () => {}, disabled: !on, ...(title ? { title } : {}), ...more });
    const item = (label: string, on: (() => void) | null, title?: string) => { items.push(entry(label, on, title)); };
    const command = (label: string, name: string, title?: string, checked?: boolean): MenuItem =>
      entry(label, () => { if (!this.run(name)) this.host.command(name); }, title, { cmd: name, ...(checked === undefined ? {} : { checked }) });
    const cmd = (label: string, name: string, title?: string) => { items.push(command(label, name, title)); };
    if (issue) {
      // (a fix found in the text as it reads, over text tracked as deleted: the deletion stays)
      item(`${issue.message}: Change to ${issue.fixed}`, () => ed.fix(keepDeleted(ed.t.runs, issue.edits), 'fix'));
      item('Leave as Written', () => { leaveAsWritten(readsAs(ed.t.runs, issue.start, issue.end, ed.isAnchor)); this.wordsChanged(); });
    }
    if (word) {
      if (issue) line();
      const [a, b] = word;
      // (the word as it reads, without text tracked as deleted in it, which a suggestion leaves as it is)
      const text = readsAs(ed.t.runs, a, b, ed.isAnchor);
      const sugg = this.speller?.suggestions(text) ?? [];
      for (const w of sugg) item(w, () => ed.fix(keepDeleted(ed.t.runs, [{ start: a, end: b, text: w }]), 'spell'));
      if (!sugg.length) item('No Suggestions', null);
      line();
      item('Add to Dictionary', () => setTypingPrefs({ dictionary: [...typingPrefs.dictionary, text] }), 'Accept this word from now on (Edit ▸ Typing and Spelling lists your words)');
      item('Ignore', () => { leaveAsWritten(text); this.speller?.ignore(text); this.wordsChanged(); }, 'Accept this word until Chemweave is closed');
    }
    // a link here
    // (the one the character clicked is of: on the right half of a link's last character the nearest place in the text is the start of the link after it)
    const links = linkSpans(ed.t.runs), under = (point && offset >= 0 ? linkAtPoint(ed.layout(), ed.t.runs, point.x, point.y) : null)
      // (a right-click on the space beside a link, in its line or past the line's end, is on no link, though the nearest place is the link's end)
      ?? (point && offset >= 0 ? undefined : links.find((s) => s.start <= offset && s.end > offset) ?? links.find((s) => s.end === offset));
    const linkHere = under?.link;
    if (under) {
      if (word || issue) line();
      const place = { offset, upstream: false }, into = () => ed.goIntoLink(under, place);
      ed.linkClicked(under, place);
      for (const l of linkMenuLines(under.link, () => { into(); void this.editLink(); }, () => { into(); ed.removeLink(); })) item(l.label, l.run, l.title);
    }
    // the usual commands, as on the ribbon
    if (word || issue || linkHere) line();
    // an equation here
    const mathHere = [offset, offset - 1].map((at) => (at >= 0 ? rt.sliceRuns(ed.t.runs, at, at + 1)[0]?.obj : undefined)).find((x) => x !== undefined && this.file?.t.objects[x]?.kind === 'math');
    if (mathHere !== undefined) {
      item('Edit Equation…', () => void this.editEquation(mathHere), 'Change it in the equation window (or double-click it)');
      line();
    }
    // a tracked change here (Review tab)
    const change = this.file && !inBox ? changesIn(this.file.t.runs).find((x) => x.start <= offset && offset <= x.end) : undefined;
    if (change) {
      const what = `${changeName(change.kind)} by ${change.author || 'unknown'}`;
      const pick = (accept: boolean) => () => { if (ed.collapsed || ed.end <= change.start || ed.start >= change.end) ed.select(change.start, change.start); this.decideChange(accept); };
      item(`Accept ${what}`, pick(true));
      item(`Reject ${what}`, pick(false));
      line();
    }
    // Cut, Copy, Paste and Delete in a row, as every mode's menu starts (UI audit U13)
    items.push({ row: [{ cmd: 'cut', label: 'Cut' }, { cmd: 'copy', label: 'Copy' }, { cmd: 'paste', label: 'Paste' }, { cmd: 'delete', label: 'Delete' }] }, null);
    if (this.host.clipboardObject) cmd('Paste as Object', 'paste-object', 'Cells copied in Excel (or another program\'s object) kept whole: double-click to change them in their program');
    cmd('Format Painter', 'format-painter', 'Copy the formatting of the text here (or of the selection) to the text you click or drag over next');
    line();
    // a footnote's number, or typing in a note: to the other end, or the other kind
    const fb = this.file?.box && !this.file.box.cell && this.file.t.objects[this.file.box.id]?.kind === 'note' ? this.file.box.id : null;
    const note = fb ?? (this.file?.box ? null : this.noteAt(offset));
    const no = note !== null ? this.file?.t.objects[note] : undefined;
    if (note !== null && no?.kind === 'note') {
      const what = no.end ? 'Endnote' : 'Footnote';
      if (fb !== null) item(`Go to ${what} Reference`, () => this.stopBox(true), 'Back to its number in the text (Escape)');
      else item(`Go to ${what}`, () => this.startBox(note), 'Its text, to type into');
      item(no.end ? 'Convert to Footnote' : 'Convert to Endnote', () => { if (fb !== null) this.stopBox(); this.convertNote(note); });
      cmd('Note Options…', 'note-options', 'How footnotes and endnotes are numbered');
      line();
    }
    cmd('New Comment', 'new-comment', 'A comment on the selection, or on the word here (Review tab)');
    const commented = (inBox ? [] : this.comments.placed()).filter((x) => x.start <= offset && offset <= x.end);
    if (commented.length) {
      const last = commented[commented.length - 1];
      item('Delete Comment', () => this.comments.remove(last.id));
      item(last.c.done ? 'Reopen Comment' : 'Resolve Comment', () => { this.comments.active = last.id; this.comments.toggleResolved(); });
    }
    line();
    const picked = this.pickedObject();
    if (picked !== null) {
      const pd = this.file?.t.objects[picked];
      if (pd?.kind === 'drawing') {
        cmd('Edit Drawing', 'edit-figure');
        if (pd.frame) cmd('Fit Figure to Structure', 'figure-fit', 'Its area just around what is drawn in it (the text around it moves to fit)');
        else cmd('Convert Structure to Figure', 'make-figure', 'Give the structure an area of its own on the page: drawing in it never moves the text around it, and text wraps around the area, even an empty one');
        if (pd.frame) cmd('Convert Figure to Structure', 'remove-figure', 'Back to a plain structure, sized by what is drawn');
      }
      const po = this.file?.t.objects[picked];
      if (po?.kind === 'picture' && po.chart) cmd('Edit Chart…', 'edit-chart');
      if (po?.kind === 'picture' && po.embed) {
        if (isChemDraw(po.embed)) cmd('Edit Drawing', 'open-object', 'Turn the ChemDraw object into a drawing here and edit it (it is kept as it came until then)');
        else cmd('Open Object', 'open-object', `Open the ${objectKind(po.embed)} in its own program; save it there to change it here`);
        item(po.embed.icon ? 'Show Contents' : 'Display as Icon', () => void this.embeddedIcon(picked, !po.embed?.icon), po.embed.icon ? 'Show what the object holds instead of its icon' : 'Show an icon with the file\'s name instead of what it holds');
      }
      if (canMakeEditable(po)) {
        cmd('Make Editable…', 'make-editable-window', 'Read the structure from the picture, preview it, and choose its style');
        cmd('Convert to Figure…', 'convert-to-figure', 'Replace the picture with an empty figure of its size, to draw the structure yourself with the picture beside it to copy or trace');
      }
      if (po?.kind === 'drawing' && po.fromPicture) {
        const st = po.fromPicture.style;
        const figure = isConvertedFigure(po);
        items.push({ label: 'Original Picture', items: [
          command('Match Original Style', 'make-editable-match', 'Draw it with the picture\'s bond length, line width and label size', st === 'match'),
          command('Use Default Style', 'make-editable-default', 'Draw it in the document\'s drawing style', st === 'default'),
          null,
          ...(figure ? [] : [command('Compare with Original', 'compare-original', 'Show the picture and the structure side by side, to see what was read wrong', this.compareCard?.id === picked)]),
          command('Trace', 'trace-original', 'Show the picture faintly on the structure, where it was, while you draw in it', traceOf(po.fromPicture).on),
          ...(figure ? [] : [command('Convert to Figure…', 'convert-to-figure', 'Draw it yourself instead: an empty figure the picture\'s size, the picture beside it to copy or trace')]),
          command('Revert to Picture', 'revert-to-picture', 'Restore the original picture'),
        ] });
      }
      if (po?.kind === 'picture' && !po.chart && !po.embed) cmd('Picture Format…', 'picture-format', 'Brightness, contrast, sharpen, recolor, transparency, Remove Background, crop to a shape or proportions');
      if (po?.kind === 'drawing' || po?.kind === 'picture') cmd('Alt Text…', 'alt-text', 'What it shows, for people who can\'t see it (screen readers); kept as its alt text in Word');
      cmd('Insert Caption…', 'insert-caption');
      const look = this.lookOf(picked);
      // (ink has no box for a frame or a shadow)
      if (!isInkObject(po)) item(look?.frame ? 'Remove Frame' : 'Add Frame', () => this.setLook(picked, { frame: look?.frame ? undefined : 0.75, frameColor: undefined }), 'A thin black line around it (Format in the panel sets its width and color)');
      if (!isInkObject(po)) item(look?.shadow ? 'Remove Shadow' : 'Add Shadow', () => this.setLook(picked, { shadow: look?.shadow ? undefined : 'soft' }), 'A soft shadow down and to the right');
      // Wrap Text opens beside its row, as in Word
      const nested = this.file ? cellHolding(this.file.t, picked) !== null || inBoxOrNote(this.file.t, picked) : false;
      const now = floatOf(this.file?.t.objects[picked])?.wrap ?? 'inline';
      const wraps: MenuItem[] = [];
      for (const [v, label, title] of WRAPS) {
        if (v === 'inline' && this.file?.t.objects[picked]?.kind === 'textbox') continue;
        if (nested && v !== 'inline') continue;
        wraps.push(entry(label, () => this.setWrap(picked, v), title, { checked: now === v }));
      }
      items.push({ label: 'Wrap Text', items: wraps });
      line();
    }
    const tg = this.tableTarget();
    if (tg) {
      // the table's commands in one group beside its row, so the menu fits the window
      const t: MenuItem[] = [
        command('Insert Row Above', 'table-row-above'),
        command('Insert Row Below', 'table-row-below'),
        command('Insert Column Left', 'table-col-left'),
        command('Insert Column Right', 'table-col-right'),
        null,
        command('Delete Row', 'table-del-row'),
        command('Delete Column', 'table-del-col'),
        command('Delete Table', 'table-delete'),
        null,
      ];
      if (canMerge(tg.t, tg.r, tg.c, 'right')) t.push(command('Merge with Cell to the Right', 'table-merge'));
      if (canMerge(tg.t, tg.r, tg.c, 'down')) t.push(command('Merge with Cell Below', 'table-merge-down', 'Join the cell with the one under it (down a column)'));
      if (this.rangeNow() && canMergeBlock(tg.t, this.rangeNow()!)) t.push(command('Merge Cells', 'table-merge-cells', 'Join the cells chosen into one'));
      if (spanOf(tg.t, tg.r, tg.c) > 1 || rowSpanOf(tg.t, tg.r, tg.c) > 1) t.push(command('Split Cells', 'table-split', 'Unmerge this cell back into separate cells'));
      t.push(
        command('Insert Table in Cell…', 'table-nest', 'A table inside this cell (a nested table, kept as one in Word)'),
        command('Fit Columns to Contents', 'table-fit', 'Each column as wide as its widest cell (structures at their own size)'),
        null,
        ...([['grid', 'Grid Lines'], ['acs', 'ACS Rules'], ['none', 'No Lines']] as const).map(([v, label]) => command(label, `table-lines-${v}`, undefined, !tg.t.style && tg.t.lines === v)),
        { label: 'Table Styles…', run: (r) => this.tables.styleGallery(r.right - 2, r.top - 5), title: 'Lines, shading and bold headings as one style (Word\'s table styles)' },
        { label: 'Borders…', run: (r) => this.tables.bordersMenu(r.right - 2, r.top - 5), title: 'Borders on the selected cells' },
        command('Cell Margins…', 'table-margins', 'Room between the cells\' edges and their text'),
        null,
        command('Split Table', 'table-split-table', 'A new table from this row down'),
        command('Convert to Text…', 'table-to-text', 'The table\'s rows back into paragraphs'),
        command('Select Table', 'table-select', 'Select the whole table (to copy, cut or delete it)'),
      );
      items.push({ label: 'Table', items: t });
      line();
    }
    if (!tg && this.file && !this.file.box) {
      const [pa, pb] = this.file.ed.selectedParas();
      if (pb > pa) { cmd('Convert Text to Table…', 'text-to-table', 'The paragraphs chosen as a table, cut into cells at tabs or commas'); line(); }
    }
    // what you would want on text: its font, a link, a structure (UI audit U13)
    if (picked === null) {
      cmd('Font…', 'font-box', 'Font, size, style, color and effects');
      if (this.file && !this.ed.collapsed) cmd('Raise Charge Digits', 'doc-raise-charges', 'The digits before a final + or − go up with the sign (Fe₃⁺ → Fe³⁺, SO₄₂⁻ → SO₄²⁻)');
      if (!linkHere) cmd('Link…', 'insert-link', 'A link on the text chosen: a web address, a place in this document or an e-mail address');
      cmd('Insert Structure', 'insert-structure', 'Draw a structure or a scheme here');
      line();
    }
    cmd('Paragraph…', 'box-para', 'Indents, spacing and line spacing');
    cmd('Style…', 'box-style', 'Change this paragraph style\'s formatting');
    cmd('Page Setup…', 'box-page', 'Paper, orientation and margins');
    cmd('Header and Footer…', 'box-hf', 'Header, footer and page numbers');
    showContextMenu(clientX, clientY, items, { run: (name) => { this.focus(); if (!this.run(name)) this.host.command(name); this.focus(); }, escaped: () => this.focus() });
    return true;
  }

  /** The highlighter's colour (the bar under "ab"); yellow to start with, as in Word. */
  private highlighter = FIRST_HIGHLIGHT;
  /** The style chosen for the last table inserted (offered first next time). */
  private lastTableKind = 'grid';
  private keepTableTab = false;

  /** The ribbon button for a command: the one just pressed or showing (a copy in a group of your own too), else the ribbon's own. */
  private ribbonButton(cmd: string): HTMLElement | null {
    return buttonFor(cmd, { kind: 'doc' }) ?? this.ribbon.querySelector<HTMLElement>(buttonsFor(cmd, '', 'doc'));
  }

  /** Word's highlighter colours, then no colour and any other colour. */
  private highlightMenu(): void {
    // the text being typed in (a table cell, a text box or a note too), as the Text Highlight Color button
    showHighlightMenu(this.ribbonButton('doc-highlight-menu')!, { now: this.file?.textEd.currentStyle().highlight, other: this.highlighter, word: true }, (c) => {
      if (c) this.highlighter = c;
      this.paintHighlighter();
      if (this.file) this.setTextStyle({ highlight: c });
      this.focus();
    });
  }

  private paintHighlighter(): void {
    const bar = this.ribbon.querySelector<HTMLElement>('#doc-hl-bar');
    if (bar) bar.style.background = this.highlighter;
  }

  private closeMenu(): void {
    if (!this.menu) return;
    this.menu.remove();
    this.menu = null;
    document.removeEventListener('pointerdown', this.closeMenuOutside, true);
  }

  // ---------------------------------------------------------------- keys and typing

  private wireInput(): void {
    const ta = this.ta;
    ta.addEventListener('keydown', (e) => this.onKey(e));
    ta.addEventListener('beforeinput', (e) => { this.left = null; this.beforeInput(e); });
    ta.addEventListener('input', () => this.onInput());
    // (in Read Mode nothing is typed, by an input method or a dead-key accent either)
    ta.addEventListener('compositionstart', () => { if (!this.reading) this.compositionStart(); });
    ta.addEventListener('compositionupdate', (e) => { if (!this.reading) this.ed.compositionUpdate(e.data ?? ''); });
    ta.addEventListener('compositionend', (e) => { this.ed.compositionEnd(this.reading ? '' : e.data ?? ''); this.syncInput(); });
    ta.addEventListener('copy', (e) => this.copy(e, false));
    ta.addEventListener('cut', (e) => { if (this.reading) { this.copy(e, false); return; } this.copy(e, true); });
    ta.addEventListener('paste', (e) => { if (this.reading) { e.preventDefault(); return; } void this.paste(e); });
    ta.addEventListener('focus', () => this.redraw());
    ta.addEventListener('blur', () => this.redraw());
  }

  /** What the hidden field holds: the text selected, or that of the cells dragged across (its line breaks as a text field keeps them). */
  private inputText(ed: TextEditing): string {
    const b = this.file?.box?.cell ? this.rangeNow() : null;
    const o = b ? this.file!.t.objects[this.cellRange!.id] : undefined;
    if (b && o?.kind === 'table') return tableTsv(blockTable(o.table, b)).replace(/\r\n/g, '\n');
    return ed.collapsed ? '' : richToPlain(ed.selected());
  }

  /** Keep the selected text in the hidden field, selected, for the system's copy, screen readers and input methods. */
  private syncInput(): void {
    if (!this.file || this.ed.composing !== null) return;
    const ed = this.ed;
    const sel = this.inputText(ed);
    if (this.ta.value !== sel) this.ta.value = sel;
    this.ta.setSelectionRange(0, sel.length);
  }

  private onKey(e: KeyboardEvent): void {
    this.left = null;
    if (!this.file) return;
    e.stopPropagation();
    // (an input method starting: its text goes in the cell the drag started in, as typing does)
    if (e.isComposing || e.keyCode === 229) { if (this.cellRange) { this.cellRange = null; this.cellsShown(); } return; }
    if (this.menu && e.key === 'Escape') { e.preventDefault(); this.closeMenu(); return; }
    this.closeMenu();
    if (e.key === 'Escape' && this.figureOffer.previewing) { e.preventDefault(); this.figureOffer.leave(); return; }
    if (e.key === 'Escape' && this.placeNext) { e.preventDefault(); this.placeNext = null; this.view.scroller.style.cursor = ''; return; }
    if (e.key === 'Escape' && this.dragging?.kind === 'column') { e.preventDefault(); this.dragging = null; this.redraw(); return; }
    if (e.key === 'Escape' && this.tables.painting) { e.preventDefault(); this.tables.setPainting(false); return; }
    if (e.key === 'Escape' && this.cellRange) { e.preventDefault(); this.cellRange = null; this.cellsShown(); return; }
    if (this.cellRange && (e.key === 'Delete' || e.key === 'Backspace') && !this.reading && this.clearBlock()) { e.preventDefault(); return; }
    if (this.reading) { this.cellRange = null; this.readingKey(e); return; }
    const ed = this.ed;
    const run = (f: () => void) => { e.preventDefault(); f(); };
    const chord = chordOf(e);
    // Word's keys first, then the text styling keys, both from the key map (Edit > Hotkeys)
    if (chord) {
      const docAction = keymap.lookup('document' as KeyContext, chord, e);
      if (docAction) {
        const cmd = parseAction(docAction).arg;
        if (this.run(cmd) || this.host.command(cmd)) { e.preventDefault(); return; }
      }
      const action = keymap.lookup('text', chord, e);
      if (action && parseAction(action).arg === 'link') return run(() => void this.editLink());
      if (action) return run(() => { const key = parseAction(action).arg as rt.Toggle; if (!this.onBlock((x) => x.toggle(key))) ed.toggle(key); });
    }
    // (cells dragged across are let go by a key that types or moves, not by one that runs a command on them, as Shift+F3 does, nor by Caps Lock)
    if (this.cellRange && !KEEPS_CELLS.has(e.key) && !(e.ctrlKey || e.metaKey)) { this.cellRange = null; this.cellsShown(); }
    const shift = e.shiftKey;
    const ctrl = isMac ? e.metaKey : e.ctrlKey;
    const word = isMac ? e.altKey : e.ctrlKey;
    const moves: Record<string, Move> = isMac && e.metaKey
      ? { ArrowLeft: 'lineStart', ArrowRight: 'lineEnd', ArrowUp: 'textStart', ArrowDown: 'textEnd' }
      : { ArrowLeft: word ? 'wordLeft' : 'left', ArrowRight: word ? 'wordRight' : 'right', ArrowUp: 'up', ArrowDown: 'down', Home: e.ctrlKey ? 'textStart' : 'lineStart', End: e.ctrlKey ? 'textEnd' : 'lineEnd' };
    // (Alt is the browser's own keys on Windows and Linux; on a Mac, Option is the word key, as in Word)
    if (moves[e.key] && (!e.altKey || (isMac && word && !e.metaKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')))) {
      return run(() => {
        const before = ed.collapsed ? ed.focus : -1;
        // (the caret goes on from the cell the drag started in: Ctrl+arrow leaves the cells chosen, as an arrow does)
        if (this.cellRange) { this.cellRange = null; this.redraw(); }
        ed.move(moves[e.key], shift);
        // past the edge of a table cell: the next cell
        const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[e.key as 'ArrowUp'];
        if (this.file?.box?.cell && !shift && !word && dir && ed.focus === before) this.cellStep(dir);
      });
    }
    if (e.key === 'PageDown' || e.key === 'PageUp') return run(() => this.pageMove(e.key === 'PageDown' ? 1 : -1, shift));
    // a document protected for filling in forms: Tab goes from field to field, Space or Enter fills one in
    if (this.file?.t.protect?.edit === 'forms' && !ctrl && !e.altKey) {
      if (e.key === 'Tab' && this.indexes.nextField(shift)) return run(() => {});
      const form = this.indexes.pickedForm();
      if (form !== null && (e.key === ' ' || e.key === 'Enter' || e.key === 'F2')) return run(() => void this.indexes.fill(form));
    }
    if (!ctrl && isMac && e.altKey && !e.ctrlKey) {
      if (e.key === 'Backspace') return run(() => ed.backspace(true));
      if (e.key === 'Delete') return run(() => ed.deleteForward(true));
    }
    if (!ctrl && !e.altKey) {
      switch (e.key) {
        case 'Enter': return run(() => this.enter(shift));
        case 'Backspace': return run(() => ed.backspace(word));
        // (Shift+Delete with text selected is Cut on Windows and Linux: left to the text field, whose cut event does it)
        case 'Delete': if (shift && !isMac && !ed.collapsed) return; return run(() => ed.deleteForward(word));
        case 'Tab': return run(() => (this.file?.box?.cell ? this.tabCell(shift) : this.tabKey(shift)));
        case 'Escape': return run(() => { if (this.file?.box) this.stopBox(true); else if (!ed.collapsed) ed.setCaret(ed.focus); });
      }
    }
    if (ctrl && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !shift) return run(() => this.undo(false));
      if (k === 'y' || (k === 'z' && shift)) return run(() => this.undo(true));
      if (k === 'a') return run(() => { this.cellRange = null; ed.selectAll(); });
      if (k === 'backspace') return run(() => ed.backspace(true));
      if (k === 'delete') return run(() => ed.deleteForward(true));
      // Ctrl+Shift+V pastes the text without its formatting
      if (k === 'v' && shift) { this.plainPaste = true; return; }
      // copying and pasting are done by the text field's own events
      if (k === 'c' || k === 'x' || k === 'v') return;
    }
    // anything else with Ctrl, Alt or a function key: the app's commands (Save, Open, New…)
    if ((e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key)) && this.host.key(e)) e.preventDefault();
  }

  /** The shape picked (not a plain text box), in the text or in a table cell typed into: what is typed goes into it (as in PowerPoint), not in place of it. */
  private pickedShape(): number | null {
    const id = this.file?.box && !this.file.box.cell ? null : this.pickedObject();
    const o = id !== null ? this.file?.t.objects[id] : undefined;
    return o?.kind === 'textbox' && o.geo && !isInkObject(o) ? id : null;
  }

  /** An input method starts putting text together: in the shape picked, if one is. */
  private compositionStart(): void {
    const shape = this.pickedShape();
    if (shape === null) {
      // (ink holds no text: after it, not in place of it, as typing is)
      const picked = this.file && !this.file.box ? this.pickedObject() : null;
      if (picked !== null && isInkObject(this.file!.t.objects[picked])) this.ed.setCaret(this.ed.end);
      this.ed.compositionStart();
      return;
    }
    // (started before the box shows, so the text field the input method is working in isn't changed under it)
    this.file!.editBox(shape)?.compositionStart();
    this.startBox(shape);
  }

  private beforeInput(e: InputEvent): void {
    if (!this.file || e.isComposing) return;
    if (this.reading) { e.preventDefault(); return; }
    const t = e.inputType;
    const ed = this.ed;
    if (t === 'insertCompositionText') return;
    e.preventDefault();
    // (a phone's keyboard sends no key for it: Delete clears the cells chosen)
    if (t.startsWith('delete') && this.clearBlock()) return;
    if (t === 'insertText' || t === 'insertReplacementText') {
      const shape = this.pickedShape();
      if (shape !== null && e.data && this.startBox(shape)) { this.ed.type(e.data); return; }
      // (ink holds no text: typed after it, not in place of it)
      const picked = this.file.box ? null : this.pickedObject();
      if (picked !== null && isInkObject(this.file.t.objects[picked])) ed.setCaret(ed.end);
      if (e.data) ed.type(e.data);
    }
    else if (t === 'insertLineBreak' || t === 'insertParagraph') this.enter(t === 'insertLineBreak');
    else if (t === 'deleteContentBackward') ed.backspace();
    else if (t === 'deleteContentForward') ed.deleteForward();
    else if (t === 'deleteWordBackward') ed.backspace(true);
    else if (t === 'deleteWordForward') ed.deleteForward(true);
    else if (t === 'historyUndo') this.undo(false);
    else if (t === 'historyRedo') this.undo(true);
    else if (t.startsWith('format')) {
      const f = ({ formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatSubscript: 'sub', formatSuperscript: 'sup' } as Record<string, rt.Toggle>)[t];
      if (f && !this.onBlock((x) => x.toggle(f))) ed.toggle(f);
    }
  }

  private onInput(): void {
    if (!this.file || this.ed.composing !== null) return;
    if (this.reading) { this.syncInput(); return; }
    const v = this.ta.value;
    const sel = this.inputText(this.ed);
    if (v !== sel) this.ed.type(v);
    this.syncInput();
  }

  /**
   * Enter: a new paragraph. At the end of a heading (or a title or caption) the new paragraph
   * is Normal, as in Word; in a list it carries the list on.
   */
  private enter(soft: boolean): void {
    const ed = this.ed;
    if (this.file?.box) { ed.enter(soft, true); return; }
    const before = ed.text;
    const p = paraAt(before, ed.start);
    const r = paraRange(before, p);
    const atEnd = ed.collapsed && ed.focus === r.end && r.end > r.start;
    const st = styleOf(this.file!.t, this.file!.t.paras[p]);
    // Shift+Enter: a line break, the next line carrying on this paragraph (Word's)
    ed.enter(soft, true);
    if (!soft && atEnd && st.next && st.next !== st.id && this.file!.t.styles[st.next]) {
      const q = paraAt(ed.text, ed.focus);
      const t = setParaStyle(this.file!.t, q, q, st.next);
      ed.update(t, null);
    }
  }

  /** Page Up and Page Down: the caret moves by a window's height. */
  private pageMove(dir: 1 | -1, extend: boolean): void {
    this.stopBox();
    const ed = this.ed;
    const lay = this.file!.layout().text;
    const c = caretPos(lay, ed.focus, ed.upstream);
    const l = lay.lines[c.line];
    const dy = (this.view.scroller.clientHeight / this.view.zoom) * 0.9 * dir;
    this.view.scroller.scrollTop += dy * this.view.zoom;
    ed.setCaret(placeAt(lay, c.x, l.y + dy), extend);
  }

  // ---------------------------------------------------------------- clipboard

  /**
   * This window's own copy of what was copied (its figures, fields, citations and their references
   * with it), kept here and put on the clipboard beside the text, so a paste here brings them back.
   */
  /**
   * The text selected as a document of its own (File > Print > Print Selection): the same styles and
   * page, its lists numbered as they are here, its fields and footnotes kept (DocFile.layoutApart
   * has them read as they do in the whole document). Null with nothing selected, or the cursor in a text box or header.
   */
  selectionAsDoc(): DocText | null {
    const f = this.file;
    if (!f || f.box || f.textEd !== f.ed || f.ed.collapsed) return null;
    const ed = f.ed, sel = ed.selected();
    const paras = numberedAsShown(fitParas(ed.t.paras, paraCount(ed.text)), ed.selectedParas()[0], sel.paras);
    return { ...f.t, runs: sel.runs, paras, track: undefined };
  }

  private keepOwnCopy(f: DocFile, sel: { runs: TextRun[]; paras: ParaStyle[] }, plain: string, data: DataTransfer, box?: OwnBox, made: Record<number, DocObject> = {}): void {
    const from0 = f.textEd;
    // (cells dragged across are a table made here: `made`)
    sel = Object.keys(made).length ? sel : { runs: sel.runs, paras: takenParas(sel.paras, from0.text, from0.start, from0.end) };
    const objects: Record<number, DocObject> = {};
    // with the structures in any table's cells
    const add = (id: number) => {
      const o = made[id] ?? f.t.objects[id];
      if (!o || objects[id]) return;
      objects[id] = withoutCommentMarks(o);
      for (const x of innerObjects(o)) add(x);
    };
    for (const r of sel.runs) if (r.obj !== undefined) add(r.obj);
    // citations bring the references they cite, so they work when pasted into another document; a
    // bibliography a reference manager filled, those it lists, so its entries are forgotten when pasted
    // where a reference has other details (review of #1405; only cited ones join the list there)
    const cited = new Set(Object.values(objects).flatMap((o) => (o.kind === 'cite' ? o.refs : o.kind === 'bib' && o.live?.for ? o.live.for.split(' ').filter(Boolean) : [])));
    const references = (f.t.references ?? []).filter((r) => cited.has(r.id));
    // (comments stay with the words they are on: a copy doesn't bring them)
    const runs = sel.runs.map((r) => { if (!r.cmt) return r; const { cmt: _, ...rest } = r; return rest; });
    const from = this.docKey(f);
    // (a chart's kept workbook is left off what goes on the clipboard, withoutBook, but kept in this
    // window's copy: a chart cut and pasted back here is moved, and keeps the workbook its file came with,
    // as a drawing's chart does, ownDrawing)
    const posted = Object.fromEntries(Object.entries(objects).map(([k, o]) => [k, o.kind === 'picture' && o.chart && 'book' in o.chart ? { ...o, chart: withoutBook(o.chart) } : o]));
    // (copied in a header, note or text box: which; and the text its fields showed)
    const all = box || sel.runs.some((r) => r.obj !== undefined) ? copiedFieldTexts(f, sel.runs) : null;
    const shown = all ? Object.fromEntries(Object.keys(objects).flatMap((k) => (all.has(Number(k)) ? [[k, all.get(Number(k))!]] : []))) : undefined;
    const hidden = runs.flatMap((r) => (r.obj !== undefined && goneInView(r, f.review) ? [r.obj] : []));
    const where = { ...(box ? { box } : {}), ...(hidden.length ? { hidden } : {}), ...(runs.some((r) => r.rev) ? { view: { mode: f.review.mode, ...(f.review.hidden ? { hidden: f.review.hidden } : {}), ...(f.review.insDel !== undefined ? { insDel: f.review.insDel } : {}) } } : {}) };
    this.clip = { text: plain, runs, paras: sel.paras, objects, references, from, ...where, ...(shown ? { shown } : {}) };
    this.clipJson = JSON.stringify({ runs, paras: sel.paras, objects: posted, references, from, ...where, ...(shown && Object.keys(shown).length ? { shown } : {}) });
    try { data.setData('application/x-' + OWN_KIND, this.clipJson); } catch { /* not every browser allows own types */ }
  }

  /**
   * Puts the copy just kept (keepOwnCopy) on the clipboard as HTML marked as this copy, so the
   * ribbon's Paste, which has no own type to read, tells it from another copy of the same text
   * (another window's, with another logo or other formatting, say).
   */
  private stampCopy(data: DataTransfer, html: string): void {
    const stamp = Math.random().toString(36).slice(2, 12);
    if (this.clip) this.clip.stamp = stamp;
    data.setData('text/html', `<div ${OWN_STAMP}="${stamp}">${html}</div>`);
  }

  /** Copy of the cells dragged across: a table of just those cells, as a whole table is copied. */
  private copyBlock(f: DocFile, b: CellBlock, data: DataTransfer): void {
    const o = f.t.objects[this.cellRange!.id];
    if (o?.kind !== 'table') return;
    this.host.copiedOther?.();
    this.clipPicture = null;
    this.clipFigure = null;
    const table = blockTable(o.table, b);
    const shown = this.shownTable(f, table, this.fieldsOutside(f));
    const plain = tableTsv(shown);
    data.setData('text/plain', plain);
    const id = nextObjectId(f.t);
    // (what is left out counts only what the markup view shows)
    const block = { [id]: { ...o, table } }, runs = [objectRun(id, {})];
    this.keepOwnCopy(f, { runs, paras: [{}] }, plain, data, undefined, block);
    this.stampCopy(data, markLeftOut(tableHtml(shown, { document: true }), leftOutOf({ ...f.t.objects, ...block }, runs, (x) => shownOnly({ runs: x, paras: [] }, f.review).runs)));
  }

  /** The text each field shows in other programs (a caption number shown as nothing is nothing there, not an invisible character). */
  private fieldsOutside(f: DocFile): Map<number, string> {
    const { pages, count } = f.pagesForFields();
    const shown = savedFieldTexts(f.t, pages, count, f.gone);
    for (const [id, text] of shown) if (text === SEQ_HIDDEN_TEXT) shown.set(id, '');
    return shown;
  }

  /**
   * A table's cells as other programs get them: as the markup view shows them, without the
   * structures in them, which other programs get no text for; fields in them (compound numbers,
   * citations, cross-references) as the text they show.
   */
  private shownTable(f: DocFile, t: TableData, shown: Map<number, string>): TableData {
    const asText = (r: TextRun): TextRun | null => (r.obj === undefined ? r : shown.has(r.obj) ? { ...r, obj: undefined, text: shown.get(r.obj)! } : null);
    return { ...t, rows: t.rows.map((row) => row.map((c) => ({ ...c, runs: shownOnly({ runs: c.runs, paras: [] }, f.review).runs.map(asText).filter((r): r is TextRun => r !== null) }))) };
  }

  private copy(e: ClipboardEvent, cut: boolean): void {
    e.preventDefault();
    const f = this.file;
    if (!f || !e.clipboardData) return;
    if (f.box && !f.box.cell) {
      // text from a text box: as text only
      const ed = f.box.ed;
      if (ed.collapsed) return;
      // (as the markup view shows it, like the document's own text below)
      const picked = ed.selected();
      const sel = shownOnly(picked, f.review);
      // (other programs get the numbers a list shows here, copied from partway down too)
      const shown = shownOnly({ runs: picked.runs, paras: numberedAsShown(fitParas(ed.t.paras, paraCount(ed.text)), ed.selectedParas()[0], picked.paras) }, f.review);
      // (its fields as the text they show, its pictures left out, as the document's text is copied)
      const texts = sel.runs.some((r) => r.obj !== undefined) ? copiedFieldTexts(f, sel.runs) : null;
      const asText = (r: TextRun): TextRun => (r.obj === undefined ? r : { ...r, obj: undefined, text: texts?.get(r.obj) ?? '' });
      const flat = { runs: shown.runs.map(asText), paras: shown.paras };
      const plain = richToPlain(flat);
      e.clipboardData.setData('text/plain', plain);
      const html = markLeftOut(richToHtml(flat, { defaultSize: 11, ownParas: sel.paras, looks: looksOf(f.t, sel.paras) }), leftOutOf(f.t.objects, sel.runs, (x) => shownOnly({ runs: x, paras: [] }, f.review).runs));
      // a logo, page number, equation or citation in it: this window's own copy too, so Paste here
      // puts it back (a cut header keeps its picture); as the markup view shows it, as the text is
      // (or a bookmark or index entry: cut, it goes along with its text)
      if (texts || (sel.paras.length > 1 && sel.paras.some((p) => p?.marks || p?.xe || p?.ta))) {
        this.keepOwnCopy(f, sel, plain, e.clipboardData, this.boxKind(f)!);
        this.stampCopy(e.clipboardData, html);
      } else {
        e.clipboardData.setData('text/html', html);
        // (else no own copy: an older one, of the same words copied elsewhere, isn't what a paste of these means)
        this.clip = null; this.clipJson = null;
      }
      if (cut) this.cutText(ed);
      return;
    }
    // cells dragged across
    const block = this.rangeNow();
    if (f.box?.cell && block) { this.copyBlock(f, block, e.clipboardData); if (cut) this.clearBlock(true); return; }
    // the document's text, or a table cell's
    const ed = f.textEd;
    if (ed.collapsed) return;
    const picked = this.pickedObject();
    if (picked !== null) {
      // a figure on its own goes as a drawing, for ChemDraw and Word
      const o = f.t.objects[picked];
      if (o.kind === 'drawing') {
        // (nothing drawn in it, so nothing is copied: and then nothing is cut, the figure with its frame and picture kept;
        // a copy leaves what was copied before, so Paste still gives that, not this blank figure)
        if (emptyContents(o.contents)) { this.host.flash(NOTHING_TO_COPY); return; }
        // kept here as the figure itself too: pasted back, it comes with its frame, picture and look
        const sel = ed.selected();
        const objects: Record<number, DocObject> = {};
        const add = (id: number) => { const x = f.t.objects[id]; if (!x || objects[id]) return; objects[id] = x; for (const y of innerObjects(x)) add(y); };
        for (const r of sel.runs) if (r.obj !== undefined) add(r.obj);
        const clip: OwnCopy = { runs: sel.runs.map((r) => { if (!r.cmt) return r; const { cmt: _, ...rest } = r; return rest; }), paras: sel.paras, objects, references: [], from: this.docKey(f) };
        this.clipFigure = null;
        const host = this.host;
        // (a flipped one as it is shown: another program, or the Canvas, gets no flip with it)
        const shown = !!o.flipH === !!o.flipV ? o.contents : shownFigure(o, f.t.drawingStyle).contents();
        const told = host.copyDrawingTold ? host.copyDrawingTold(shown, f.t.drawingStyle) : host.copyDrawing(shown, f.t.drawingStyle).then((message) => ({ message, onClipboard: true }));
        void told.then(({ message, onClipboard }) => {
          const stamp = host.lastCopyStamp?.() ?? 0;
          if (stamp) this.clipFigure = { stamp, clip };
          if (!cut) { host.flash(message); return; }
          // Cut deletes the figure once the copy is made, and only when the clipboard took it and the
          // figure is still the one picked, as it was (else it stays, and the message says why)
          if (!onClipboard) { host.flash('Not cut: this browser would not put the figure on the clipboard, so it was left in place. Paste in this window still gives it.', 6000); return; }
          if (this.file !== f || f.textEd !== ed || this.pickedObject() !== picked || f.t.objects[picked] !== o) { host.flash('Not cut: the figure or the selection changed while it was being copied, so it was left in place. Cut again to cut it as it is now.', 6000); return; }
          if (!ed.replaceSelection([], undefined, 'cut')) return;
          host.flash(message.replace(/^Copied/, 'Cut'));
        }, (err) => host.flash('Could not copy: ' + String(err) + (cut ? ' The figure was left in place.' : '')));
        return;
      }
    }
    // (anything else copied here: the last drawing copied isn't what a paste elsewhere should find)
    this.host.copiedOther?.();
    this.clipPicture = null;
    this.clipFigure = null;
    const sel = ed.selected();
    const shown = this.fieldsOutside(f);
    // what other programs get is the text as it reads here: text marked deleted that the markup view hides is left out
    const view = f.review;
    // a table on its own goes as cells (tab-separated and an HTML table), for a sheet, a slide, Excel and Word
    const tableOf = (id: number | undefined) => {
      const o = id === undefined ? undefined : f.t.objects[id];
      return o?.kind === 'table' ? this.shownTable(f, o.table, shown) : null;
    };
    const lone = sel.runs.length === 1 && sel.runs[0].obj !== undefined ? f.t.objects[sel.runs[0].obj] : undefined;
    const table = lone ? tableOf(sel.runs[0].obj) : null;
    // fields show their text in other programs; figures are left out of plain text
    // (the paragraphs' styles fitted to what is left)
    const vis = shownOnly(sel, view);
    const visible = vis.runs, ownParas = vis.paras;
    // (other programs get the numbers a list shows here, copied from partway down too)
    const visParas = shownOnly({ runs: sel.runs, paras: numberedAsShown(fitParas(ed.t.paras, paraCount(ed.text)), ed.selectedParas()[0], sel.paras) }, view).paras;
    const plainRuns = visible.map((r) => (r.obj !== undefined ? { ...r, obj: undefined, text: shown.get(r.obj) ?? '' } : r));
    const plain = table ? tableTsv(table) : richToPlain({ runs: plainRuns, paras: visParas });
    e.clipboardData.setData('text/plain', plain);
    // tables among the text go to Word as tables
    const htmlRuns = visible.map((r, i) => (tableOf(r.obj) ? r : plainRuns[i]));
    const copied = table ? tableHtml(table, { document: true }) : richToHtml({ runs: htmlRuns, paras: visParas }, { defaultSize: 11, ownParas, looks: looksOf(f.t, ownParas), objectHtml: (r) => { const t = tableOf(r.obj); return t ? tableHtml(t, { document: true }) : null; } });
    this.keepOwnCopy(f, sel, plain, e.clipboardData);
    // (with a count of the structures, equations and pictures it can't bring, for a paste on a slide or a canvas to say)
    this.stampCopy(e.clipboardData, lone && !table ? copied : markLeftOut(copied, leftOutOf(f.t.objects, visible, (x) => shownOnly({ runs: x, paras: [] }, view).runs)));
    // a picture on its own also goes as a PNG, for other programs and the other modes (which takes
    // the clipboard over: pasted back here, it is known by its size and comes back as copied)
    if (lone?.kind === 'picture' && this.host.copyPicture) {
      // (cropped: only what is shown, which is the size it comes back at)
      // (turned or flipped: as it is seen, so its size is the turned picture's)
      const turn = turnOf(lone);
      // (a chart is copied as drawn from its data now: the picture kept with it is old once it was changed another way)
      const fresh = lone.chart ? chartPictureAs(lone.chart, lone.w, lone.h, lone.src) : null;
      const crop = fresh ? undefined : lone.crop;
      const basePx = fresh?.px ?? lone.px;
      const shownPx = basePx && crop ? (({ w, h }) => ({ w, h }))(croppedPixels(basePx.w, basePx.h, crop)) : basePx ?? null;
      const px = shownPx && turn ? turnedPixels(shownPx.w, (shownPx.w * lone.h) / Math.max(1e-9, lone.w), turn.rot) : shownPx;
      // (with its Picture Format settings worked in, a shape cut too: what the shape hides is not copied)
      const copyPicture = this.host.copyPicture;
      // (known again by the size of the PNG actually made, which is smaller past 16 megapixels and rounded)
      let made: { w: number; h: number; thumbs?: number[][] | null } | null = null;
      // (strict: never the picture without them, which would hold what a shape cut or removed background hides)
      const fxFailed = { is: false };
      const src = showsFx(lone) ? fxSrcAsync(lone, true).catch((err: unknown) => { fxFailed.is = true; throw err; }) : Promise.resolve(fresh?.src ?? lone.src);
      const id = sel.runs[0].obj;
      const host = this.host;
      const mine = this.clip;
      void src.then((s) => copyPicture(s ?? lone.src, crop, turn, { w: lone.w, h: lone.h }, (got) => { made = got; })).then((m) => {
        // (only what the clipboard took, and only while it is still the last copy: a slow first copy
        // doesn't stand in for the one made after it)
        if (this.clip === mine && m.startsWith('Copied')) this.clipPicture = made ?? px;
        if (!cut) { host.flash(m); return; }
        // (a browser that wouldn't take the picture: Cut leaves it in place, as a copy that failed does)
        if (!m.startsWith('Copied')) { host.flash(`${m} The picture was left in place.`, 6000); return; }
        // Cut deletes the picture once it is copied, and only when it is still the one picked, as it
        // was (else it stays, and the message says why)
        if (this.file !== f || f.textEd !== ed || this.pickedObject() !== id || id === undefined || f.t.objects[id] !== lone) { host.flash('Not cut: the picture or the selection changed while it was being copied, so it was left in place. Cut again to cut it as it is now.', 6000); return; }
        if (!ed.replaceSelection([], undefined, 'cut')) return;
        host.flash(m.replace(/^Copied/, 'Cut'));
      }, (err: unknown) => {
        const why = fxFailed.is ? 'Could not copy the picture with its Picture Format settings.' : `Could not copy the picture: ${err instanceof Error ? err.message : String(err)}`;
        host.flash(why + (cut ? ' The picture was left in place.' : ''), cut ? 6000 : undefined);
      });
      return;
    }
    if (cut) this.cutText(ed);
  }

  /** Takes the selected text out once it is copied (keepOwnCopy): the copy is that text itself until it is pasted (pasteMoves), also after Undo of that paste, but not once the cut is undone. */
  private cutText(ed: TextEditing): void {
    const was = ed.t, { text, start, end } = ed;
    const last = start > 0 && text[start - 1] !== '\n' ? ed.selected().paras.at(-1) : undefined;
    // (an entry that a paragraph not cut has too, as when a tracked cut and paste were decided apart, stays that one's; not one deleted with Track Changes, which this text was moved from)
    const p1 = paraAt(text, start), p2 = paraAt(text, end), heads = ownHeads(was.runs);
    const stays = marksOf(was.paras.filter((_p, k) => (k < p1 || k > p2) && heads[k] !== 'del')).entries;
    if (!ed.replaceSelection([], undefined, 'cut')) return;
    // (with Track Changes, text is only marked deleted, but what was put in with it goes)
    const gone = ed.text.length === text.length - (end - start);
    if (!this.clip) return;
    // (with Track Changes those are a copy's: they go when it is rejected)
    const own = (p: ParaStyle): ParaStyle => { const made = ownEntries(p, stays); return made !== p && this.file?.t.track ? noteCopied([made])[0] : made; };
    if (stays.size) this.clip.paras = this.clip.paras.map(own);
    this.clip.moved = { gone, on: true, ed, was, now: ed.t, ...(last && gone ? { back: { runs: ed.t.runs, at: ed.start, last: stays.size ? own(last) : last } } : {}) };
  }

  /** After Undo or Redo: whether the text cut last is out of the document and not pasted yet, so that the next paste moves it. */
  private stepMoved(): void {
    const m = this.clip?.moved, f = this.file;
    // (a step taken in another document changes nothing in the one the text was cut from)
    if (!m || (f && this.clip!.from !== this.docKey(f))) return;
    const t = f?.ed.t;
    // (cut in a cell or box, whose steps are its own: a copy from then on; text cut from the document and pasted in a cell is told by the document's steps, as ever)
    if (!f || m.ed !== f.ed) m.on = false;
    else if (t === m.was || t === m.pasted?.now) m.on = false;
    else if (t === m.now || t === m.pasted?.was) m.on = true;
  }

  /** Whether this paste puts back text cut from this document (its first paste); it is a copy from then on. */
  private pasteMoves(own: OwnCopy, f: DocFile): { own: OwnCopy; moved: OwnCopy['moved'] } {
    const { moved } = own, ed = f.textEd, back = moved?.back;
    if (!moved?.on || own.from !== this.docKey(f)) return { own, moved: undefined };
    moved.on = false;
    moved.pasted = { was: f.ed.t };
    // (once it is in: the text to know Redo of this paste by; a paste the protected document turned away leaves the text still to be moved)
    const was = f.ed.t, into = ed.t;
    queueMicrotask(() => {
      if (f.ed.t === was && ed.t === into) { moved.on = true; moved.pasted = undefined; } else if (moved.pasted) moved.pasted.now = f.ed.t;
    });
    const there = back && ed.t.runs === back.runs && ed.start === back.at && ed.end === back.at;
    return { own: there ? { ...own, paras: [...own.paras.slice(0, -1), back.last] } : own, moved };
  }

  /** The document a cut is pasted back into, without the marks it left there. */
  private withoutLeft(t: DocText, own: OwnCopy, moved: OwnCopy['moved']): DocText { return moved && own.paras.length > 1 ? withoutTaken(t, own.paras) : t; }

  /** Puts text pasted from this window's own copy in the text typed into, with its marks (`moved`: pasteMoves). */
  private pasteMarked(f: DocFile, ed: TextEditing, runs: TextRun[], paras: ParaStyle[], moved: OwnCopy['moved'], kind: string | null): void {
    // (one list item brings its list, and leaves its marks where it was)
    if (paras.length < 2) { ed.replace(ed.start, ed.end, runs, parasToPaste(paras.map(bareMarks)), kind); return; }
    if (moved && ed !== f.ed) {
      // (the cell or box typed into has its text apart from the document's)
      const held = withoutTaken({ ...f.t, runs: ed.t.runs, paras: ed.t.paras, objects: {} }, paras).paras;
      if (held.some((p, i) => p !== ed.t.paras[i])) ed.update({ ...ed.t, paras: held }, kind);
    }
    ed.replace(ed.start, ed.end, runs, moved ? paras : pastedMarks(paras, f.t, ed.t, ed.start, ed.end), kind);
  }

  /**
   * Is a pasted picture the same size as the one copied here also that picture? A picture of the same
   * size is often another (a screenshot, the same camera): its thumbnail must match too. Without a
   * thumbnail on either side (no canvas), the size alone says so, as before.
   */
  private async samePicture(cp: { thumbs?: number[][] | null }, gp: { bytes: Uint8Array; mime: string }): Promise<boolean> {
    if (!cp.thumbs?.length || !this.host.pastedThumb) return true;
    const got = await this.host.pastedThumb(gp.bytes, gp.mime);
    return !got || cp.thumbs.some((t) => sameThumb(t, got));
  }

  /**
   * Is what the clipboard holds (its text, and its HTML when there is any) this window's last copy?
   * It is known by the mark in its HTML; where it can't be told whether there is HTML, by its text.
   */
  private isClip(c: { text: string; stamp?: string }, text: string, html?: string): boolean {
    if (c.stamp && html !== undefined) return html.includes(`${OWN_STAMP}="${c.stamp}"`);
    return text.replace(/\r\n?/g, '\n') === c.text;
  }

  /** Paste (from the text field's paste event, or from a menu with null). */
  async paste(e: ClipboardEvent | null): Promise<void> {
    e?.preventDefault();
    e?.stopPropagation();
    const f = this.file;
    if (!f) return;
    const plain = this.plainPaste;
    this.plainPaste = false;
    const ink = plain ? false : this.pageInk?.paste(e) ?? false;
    if (ink === true || (ink && await ink)) { if (!this.canInk()) this.host.flash('Ink is drawn in Print Layout view (View ▸ Print Layout).'); return; }
    if (this.file !== f) return;
    // (a figure copied or cut here that the browser would not put on the clipboard: that, from readPaste, not this document's older copy the clipboard still holds)
    const refusedCopy = !!this.host.copyRefused?.(), refused = !plain && refusedCopy;
    // our own copy (with figures and fields): in the event in a browser, else the last copy made here
    let own: OwnCopy | null = null;
    if (!refused) try {
      const j = e?.clipboardData?.getData('application/x-' + OWN_KIND);
      // (written by another window, another program or a page: its text checked first)
      // (this window's own copy: as it was made, with any chart's kept workbook, which its text leaves off)
      if (j) own = j === this.clipJson ? this.clip ?? JSON.parse(j) : checkedOwn(JSON.parse(j));
    } catch { own = null; }
    const html = e?.clipboardData?.getData('text/html') ?? '';
    const text0 = e?.clipboardData?.getData('text/plain') ?? '';
    // (a copy made in a box is known by the mark in its HTML, when there is HTML: another copy of the same text is not it)
    if (!own && !refused && this.clip && (text0 || (this.clip.stamp && html))) own = this.isClip(this.clip, text0, html || undefined) ? this.clip : null;
    if (f.box && !f.box.cell) {
      // into a text box: text only (figures go in the page's text); from Paste ▾, as the clipboard has it
      // (after a drawing copied here that the browser would not take: that drawing is what Paste means,
      // and it has no text, so the older text still on the clipboard is not pasted into the text box)
      if (refusedCopy) { this.host.flash(NO_TEXT_IN_DRAWING); return; }
      const box = f.box;
      // (a paste with no plain text in the Windows app, as a drawing copied here as an object for Word has: read too, for its SMILES)
      const read = e && !pasteLacksText(e.clipboardData) ? null : await this.host.readPaste(null, !!this.clip?.box);
      // (another document shown, or another box typed in, while the clipboard was read: nowhere)
      if (this.file !== f || f.box !== box) return;
      // (from a menu, no paste event: the clipboard's text is still what was copied here last, as Ctrl+V
      // finds it; a copy made in a box is known by the mark in its HTML, when the clipboard gives the
      // HTML, as another copy of the same text is not this one)
      if (!own && !e && !plain && this.clip && (read?.text || read?.html || read?.mark)) own = this.isClip(this.clip, read.text ?? '', read.mark ?? read.html) ? this.clip : null;
      // this window's own copy with figures or fields in it, copied in a box of this kind (a header's
      // logo or page number cut): with them (copied in the text, it comes as its text, below, as
      // a header takes no citation and a note no picture)
      const kind = this.boxKind(f);
      if (own && !plain && kind && own.box === kind) {
        // (a drawing from another document brings compounds this one may not have, as one pasted into the text does)
        const drawn = Object.values(own.objects).some((o) => o.kind === 'drawing') && BOX_TAKES[kind]('drawing');
        if (!drawn || await this.ownLabelsFree(own)) this.pasteOwnInBox(own, kind);
        return;
      }
      const h = plain ? '' : html || read?.html || read?.mark || '';
      const t = text0 || read?.text || '';
      const r = h ? htmlToRich(h) : null;
      // (copied in the text or a table cell: its citations, fields and numbers go in live, the rest as its
      // text, formatted as the text of any copy pasted here is; with a table or list in it, all as text)
      // (as the markup view showed it where it was copied: what it left out was not in the copy)
      const seen = own && !own.box && !plain ? shownOnly({ runs: own.runs, paras: own.paras }, own.view ?? f.review) : null;
      if (own && seen && kind && r && Math.abs(r.paras.length - seen.paras.length) < 2) {
        const kinds = seen.runs.flatMap((x) => (x.obj === undefined ? [] : [own!.objects[x.obj]?.kind]));
        if (kinds.some(takesFromText(kind)) && !kinds.some((k) => k !== 'note' && LISTS_AND_BOXES.includes(k))) {
          const paras = marksBrought(seen.paras.map((_, i) => offThePage(r.paras[i] ?? {})), seen.paras, kind);
          // (a size or font given by hand stays, as it does in a copy with no field in it)
          this.pasteOwnInBox({ ...own, runs: seen.runs, paras }, kind, takesFromText(kind));
          return;
        }
      }
      const before = box.ed.t;
      // (HTML with no text in it, as a shape cut here has: nothing goes in, and the selected text stays)
      const some = r ? r.runs.some((x) => x.text) : !!t;
      const paras = r ? parasToPaste(own && !plain ? marksBrought(r.paras, (seen ?? own).paras, kind) : r.paras) : undefined;
      if (r && some) box.ed.replaceSelection(rt.normalizeRuns(r.runs.map((x) => ({ ...x, obj: undefined }))), paras && pastedMarks(paras, f.t, box.ed.t, box.ed.start, box.ed.end));
      else if (t) box.ed.pastePlain(t);
      else this.host.flash(NOTHING_TO_PASTE);
      // (this window's copy from the document's text: its fields and tables came as their text)
      if (own && !plain && kind && !this.pasteRefused(f, box.ed, before, !!(r ? rt.plainText(r.runs) : t))) {
        // (a table is in the copy's text for other programs, but not in the text kept for here)
        const made = own, noTables = !!r && hasOwnText(h);
        this.sayLeftOut(made, kind, (id) => { const k = made.objects[id]?.kind; return !NOT_AS_TEXT.includes(k) && !(noTables && k === 'table'); });
      }
      return;
    }
    // (Keep Text Only after a drawing copied here that the browser would not take: that drawing is what
    // the clipboard means now, and it has no text; the older text still there is not pasted in its place)
    if (plain && refusedCopy) { this.host.flash(NO_TEXT_IN_DRAWING); return; }
    if (own && !plain) { if (await this.ownLabelsFree(own)) this.pasteOwn(own); return; }
    // (from a menu, with the HTML the mark of this window's last copy is in: another copy of the same text isn't it)
    const got = await this.host.readPaste(e, !e && !plain && !refused && !!this.clip?.stamp);
    // (another document shown while the clipboard was read: the paste goes nowhere rather than into it)
    if (this.file !== f) return;
    // from a menu (no paste event): the clipboard's text is still what was copied here last
    if (!e && !plain && !refused && this.clip && (got.text || (this.clip.stamp && (got.mark ?? got.html))) && this.isClip(this.clip, got.text ?? '', got.mark ?? got.html)) { const copy = this.clip; if (await this.ownLabelsFree(copy)) this.pasteOwn(copy); return; }
    const ed = f.textEd;
    // the picture copied here last (copied as a PNG): the copy, with its crop, look and chart
    const cp = this.clipPicture, gp = got.picture;
    const gs = gp && cp && !plain && this.clip ? imageSize(gp.bytes, gp.mime) : null;
    const clip = this.clip;
    if (gs && clip && gs.w === cp!.w && gs.h === cp!.h) {
      const same = await this.samePicture(cp!, gp!);
      // (another document shown while the picture was read: the paste goes nowhere rather than into it)
      if (this.file !== f) return;
      // (the copy as it was when the paste began, not one made while the picture was read)
      if (same && this.clipPicture === cp) { if (!(await this.ownLabelsFree(clip))) return; const was = this.file?.t; this.pasteOwn(clip); this.caretAfterPaste(was); return; }
    }
    // (Keep Text Only: a structure or picture copied with its text pastes as the text)
    // a figure copied or cut here on its own, still what the clipboard holds: the figure itself, with its frame, picture and look
    const cf = this.clipFigure;
    if (got.drawing && !plain && got.own && cf && cf.stamp === got.own) { if (!(await this.ownLabelsFree(cf.clip))) return; const was = this.file?.t; this.pasteOwn(cf.clip); this.caretAfterPaste(was); return; }
    if (got.drawing && !plain) {
      if (!(await this.labelsFree([got.drawing], 'pasted'))) return;
      // a pasted figure leaves the caret after it (as pasted text does), so typing doesn't replace it
      const id = this.insertObject({ kind: 'drawing', contents: got.drawing }, 'Paste Structure');
      if (!usedObjects(f.t).has(id)) return;
      this.caretAfterPaste();
      if (got.drawingNote) this.host.flash(got.drawingNote, 8000);
      return;
    }
    // (a web page's Copy Image has HTML beside it, an <img> with no text: the picture is what was copied)
    if (got.picture && !plain && !got.text && !text0 && !htmlToRich(html || got.html || '')) { const was = this.file?.t; this.dropPicture(got.picture.bytes, got.picture.mime, got.picture.size); this.caretAfterPaste(was); return; }
    const h = plain ? '' : html || got.html || '';
    // cells (from a sheet, a slide's table, Excel or Word) become a table in the text
    // (HTML of several tables and nothing else: each of them, one after another, as one paste)
    const grids = plain || f.box ? null : h ? (onlyTable(h) ? tablesIn(h).map((x) => pastedTable(x, null)) : null) : [tsvTable(text0 || got.text || '')];
    if (grids?.length && grids.every((g) => g)) {
      const inCells = grids.flatMap((g) => g!.flatMap((row) => row.flatMap((c) => (c.drawing ? [fitted(c.drawing, f.t.drawingStyle).contents()] : []))));
      if (!(await this.labelsFree(inCells, 'pasted'))) return;
      const N = styleOf(f.t, {});
      const room = f.layout().textW;
      let last = -1;
      for (const [i, cells] of grids.entries()) {
        // (a structure in cells copied from a spreadsheet here goes in its cell as the drawing)
        const own = nextObjectId(f.t);
        const drawn = cellsForDocument(cells!, own + 1, f.t.drawingStyle, (c, s) => figures.size(c, s));
        const t0 = tableFromCells(drawn.rows, this.host.measure, N.size, { head: 0 });
        // (as wide as each cell's text in the document's font with its margins, so none of it wraps; a long text is held to a sensible width)
        const least = 2 * N.size + 2 * CELL_PAD.x, most = 40 * N.size + 2 * CELL_PAD.x;
        t0.cols = fitDocColumns({ ...t0, lines: 'grid' }, f, Infinity, room).cols.map((w) => Math.max(least, Math.min(most, w)));
        for (const [k, w] of drawn.width) t0.cols[k] = Math.max(t0.cols[k], w);
        // as wide as its text needs, up to the width of the text
        const wide = t0.cols.reduce((a, b) => a + b, 0);
        if (wide > room) t0.cols = narrowedTo(t0.cols, room);
        // each table after the one before it, in an empty paragraph of its own
        if (last >= 0) {
          const at = objectOffsets(f.t.runs).get(last);
          if (at !== undefined) { f.ed.replace(at + 1, at + 1, [{ ...f.ed.typingStyle(), text: '\n' }], undefined, null); f.ed.setCaret(at + 2, false); }
        }
        last = nextObjectId(f.t);
        if (!this.insertTableObject({ ...t0, cols: t0.cols.map((w) => Math.floor(w * 100) / 100), lines: 'grid', head: 0, align: Array(t0.cols.length).fill('left') }, i ? null : 'Paste table', false, drawn.objects)) return;
      }
      // (rows left out to stay within the paste's limits are said; review of PR #1085)
      const cut = grids.map((g) => rowsLeftOutNote(g!)).filter(Boolean);
      if (cut.length) this.host.flash(cut.join(' '), 10000);
      return;
    }
    const rich = h ? htmlToRich(h) : null;
    if (rich?.runs.some((r) => r.text)) {
      // pasted text takes the font and size of the text it goes into, unless it brings its own
      const base = ed.typingStyle();
      const runs = rich.runs.map((r) => ({ ...r, size: r.size ?? base.size, font: r.font ?? base.font }));
      const style = styleOf(f.t, ed.currentPara());
      const paras = parasToPaste(rich.paras)?.map((p) => ({ ...p, align: p.align ?? (style.align === 'left' ? undefined : style.align), spaceAfter: p.spaceAfter ?? style.spaceAfter }));
      ed.replaceSelection(rt.normalizeRuns(runs), paras && pastedMarks(paras, f.t, ed.t, ed.start, ed.end));
      const left = leftOutNote(h);
      if (left) this.host.flash(left, 8000);
      return;
    }
    const text = text0 || got.text || '';
    if (text) ed.pastePlain(text);
    else this.host.flash(NOTHING_TO_PASTE);
  }

  /** After a pasted figure (insertObject picks it): the caret goes after it, in the cell or the text; what was selected stays so when the document (`was`) turned the paste away. */
  private caretAfterPaste(was?: DocText): void {
    const f = this.file;
    if (!f || f.t === was) return;
    const ed = f.box?.cell ? f.box.ed : f.ed;
    ed.setCaret(ed.end, false);
  }

  /** A header or footer, a note or a text box being typed into (not a table cell): which. */
  private boxKind(f: DocFile): OwnBox | null {
    const b = f.box;
    if (!b || b.cell) return null;
    return b.hf ? 'hf' : f.t.objects[b.id]?.kind === 'note' ? 'note' : 'textbox';
  }

  /** Whether the table cell, text box, note or header typed into takes what a command puts in (`kind`, from TEXT_INSERTS). */
  private boxTakes(f: DocFile, kind: string | undefined): boolean {
    const inBox = this.boxKind(f);
    return !!kind && (!!f.box?.cell || (inBox === 'hf' ? kind === 'field' : !!inBox && BOX_TAKES[inBox](kind)));
  }

  /**
   * This window's own copy, made in a box of the same kind, pasted into the header, footer, note
   * or text box typed into: its figures and fields with it, as far as such a box takes them
   * (BOX_TAKES), the rest as the text they showed. Or a copy made in the text, with what such a box
   * takes of that (takesFromText).
   */
  private pasteOwnInBox(own: OwnCopy, kind: OwnBox, takes: (kind: string) => boolean = BOX_TAKES[kind]): void {
    const f = this.file!;
    const b = f.box!;
    if (own.from !== this.docKey(f)) own = refsAsHere(own, f.t.references);
    const { own: mine, moved } = this.pasteMoves(own, f);
    own = { ...mine, objects: shownTextFor(own.objects, own.references, f.t.references) };
    const { ids, objects: all } = pastedObjects(f.t, own.objects, own.from === this.docKey(f));
    // (only the figures and fields placed join the document: none left over that nothing shows)
    const objects = { ...f.t.objects };
    const placed = new Set<number>();
    const runs = own.runs.flatMap((r): TextRun[] => {
      if (r.obj === undefined) return r.text.includes(OBJECT_CHAR) ? [] : [r];
      const id = ids.get(r.obj);
      const o = id === undefined ? undefined : all[id];
      if (id !== undefined && o && takes(o.kind)) { placed.add(id); return [{ ...r, obj: id }]; }
      const text = own.shown?.[r.obj];
      const { obj: _, ...rest } = r;
      return text ? [{ ...rest, text }] : [];
    });
    // (nothing this box takes: the selected text stays)
    if (!runs.some((r) => r.text)) { this.host.flash(NOTHING_TO_PASTE); return; }
    for (const id of placed) {
      const o = all[id];
      objects[id] = o.kind === 'ref' ? { ...o, target: pastedTarget(o.target, ids, all, placed) } : o;
    }
    // (references for the citations placed only)
    const cited = new Set([...placed].flatMap((id) => { const o = objects[id]; return o?.kind === 'cite' ? o.refs : []; }));
    const have = new Set((f.t.references ?? []).map((r) => r.id));
    const adding = (own.references ?? []).filter((r) => !have.has(r.id) && cited.has(r.id));
    const next = this.withoutLeft({ ...f.t, objects, ...(adding.length ? { references: [...(f.t.references ?? []), ...adding] } : {}) } as DocText, own, moved);
    // (the box's text joins the paste's step of Undo)
    // (with nothing to put in, only the protection tells whether a protected document turned the paste away)
    if (!this.pasteWith(next, () => {
      f.joinBox(() => this.pasteMarked(f, b.ed, rt.normalizeRuns(runs), own.paras, moved, 'edit'));
    }) && (runs.length || f.t.protect?.edit !== 'trackedChanges')) return;
    // the typing there starts again from here, so the paste is the document's step of Undo alone (not
    // also one of the box's own, whose Undo would leave the figures behind and make a step over the paste)
    this.typingAgain(f);
    this.sayLeftOut(own, kind, (id) => { const to = ids.get(id); return (to !== undefined && placed.has(to)) || (own.box ? !!own.shown?.[id] : !NOT_AS_TEXT.includes(own.objects[id]?.kind)); });
  }

  /** Did a protected document turn away a paste into the box typed into: its text is as it was `before` (`any`: there was something to put in; with nothing, only the protection tells). */
  private pasteRefused(f: DocFile, ed: TextEditing, before: TextEditing['t'], any: boolean): boolean {
    const p = f.t.protect;
    return !!p && (ed.t === before || rt.plainText(ed.t.runs) === rt.plainText(before.runs)) && (any || p.edit !== 'trackedChanges');
  }

  /** Say what a paste of this window's own copy left out of the header, note, text box or table cell typed into (`kept`: what went in, itself or as its text). */
  private sayLeftOut(own: OwnCopy, kind: OwnBox | 'cell', kept: (id: number) => boolean): void {
    const hidden = new Set(own.hidden);
    const out = new Set(own.runs.flatMap((r) => {
      const o = r.obj === undefined ? undefined : own.objects[r.obj];
      return o && !hidden.has(r.obj!) && !kept(r.obj!) ? [LEFT_OUT_NAMES[o.kind] ?? 'fields'] : [];
    }));
    if (!out.size) return;
    const names = [...out].sort();
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    const numbered = kind === 'cell' ? [] : ['citations', 'notes'].filter((x) => out.has(x));
    const numbers = numbered.length ? ` The numbers of the ${numbered.join(' and ')} went in as text.` : '';
    this.host.flash(`Left out of the paste into ${BOX_NAMES[kind]}: ${list}.${numbers}`, 6000);
  }

  /** As cellAgain, for the note or text box typed into: its typing starts again from here. */
  private boxAgain(): void {
    const f = this.file;
    const b = f?.box;
    if (!f || !b || b.cell || b.hf) return;
    const { id } = b;
    const { start, end, text } = b.ed;
    f.endBox();
    if (!this.startBox(id)) return;
    f.box?.ed.select(sameOffset(text, f.box.ed.text, start), sameOffset(text, f.box.ed.text, end));
  }

  /**
   * One step of Undo that puts a paste's figures and fields in the document (`next`) and then its
   * text (`text`). False when a protected document turned the text away: the figures, which nothing
   * would show, are taken out again with the step, and nothing was pasted.
   */
  private pasteWith(next: DocText, text: () => void, kind: string | null = 'paste'): boolean {
    const f = this.file!;
    const was = f.mark(), recorded = f.box?.recorded;
    f.ed.update(next, kind);
    if (f.t === was.ed.t) return false;
    const mid = f.t;
    text();
    if (f.t !== mid || !mid.protect) return true;
    f.goBack(was);
    if (f.box && recorded !== undefined) f.box.recorded = recorded;
    return false;
  }

  /**
   * Whether drawings from elsewhere may go in where the caret is, as far as their compound labels go
   * (the host asks). False, too, when another document shows or the caret has moved by the answer:
   * what was looked at would not be what is replaced.
   */
  private async labelsFree(contents: Contents[], what: 'pasted' | 'inserted'): Promise<boolean> {
    const f = this.file;
    if (!f || !contents.length || !this.host.labelsAllow) return !!f;
    const place = () => { const ed = f.textEd; return [f.box?.id, f.box?.hf?.page, f.box?.hf?.kind, f.box?.cell?.r, f.box?.cell?.c, ed.anchor, ed.focus].join(); };
    const at = place(), ed = f.textEd, picked = this.pickedObject();
    const replaced = new Set(usedObjects({ objects: f.t.objects, runs: rt.sliceRuns(ed.t.runs, ed.start, ed.end) }));
    if (picked !== null) replaced.add(picked);
    if ((await this.host.labelsAllow(contents, what, replaced)) === false) return false;
    if (this.file !== f) return false;
    if (place() !== at) { this.host.flash(`The structure was not ${what}: the cursor moved while its label was checked. Try again.`, 6000); return false; }
    return true;
  }

  /** The same for a copy made here: only one from another document brings compounds this one may not have. */
  private async ownLabelsFree(own: OwnCopy): Promise<boolean> {
    if (own.from === this.docKey(this.file!)) return true;
    return this.labelsFree(Object.values(own.objects).flatMap((o) => (o.kind === 'drawing' ? [o.contents] : [])), 'pasted');
  }

  /** Paste text copied in a document here, with new ids for its figures and fields. */
  private pasteOwn(own: OwnCopy): void {
    const f = this.file!;
    // (a citation copied before its reference was changed, or from another document whose copy of it
    // differs, shows this document's reference, not a reference manager's text of the old one)
    if (own.from !== this.docKey(f)) own = refsAsHere(own, f.t.references);
    const { own: mine, moved } = this.pasteMoves(own, f);
    own = { ...mine, objects: shownTextFor(own.objects, own.references, f.t.references) };
    const { ids, objects: brought } = pastedObjects(f.t, own.objects, own.from === this.docKey(f));
    const objects = moved ? brought : pastedInnerMarks(f.t, brought, new Set([...ids.values()].filter((id) => !f.t.objects[id])), rt.sliceRuns(f.textEd.t.runs, f.textEd.start, f.textEd.end));
    // a pasted reference keeps pointing at its pasted caption, or at the caption it pointed to here
    const remap = (runs: TextRun[]) => runs.map((r) => (r.obj !== undefined ? { ...r, obj: ids.get(r.obj) } : r)).filter((r) => r.obj !== undefined || !r.text.includes(OBJECT_CHAR));
    for (const [, id] of ids) {
      const o = objects[id];
      if (o.kind === 'ref') objects[id] = { ...o, target: pastedTarget(o.target, ids, objects) };
      // the structures in a pasted table's cells are its own copies
      if (o.kind === 'table') objects[id] = { ...o, table: { ...o.table, rows: o.table.rows.map((row) => row.map((cell) => ({ ...cell, runs: remap(cell.runs) }))) } };
      // and the citations in a pasted footnote
      if (o.kind === 'note') objects[id] = { ...o, runs: remap(o.runs) };
      // and the equations, fields and figures in a pasted text box
      if (o.kind === 'textbox') objects[id] = { ...o, runs: remap(o.runs) };
    }
    const b = f.box?.cell ? f.box : null;
    // into a table cell: no text boxes, bibliographies or notes inside it (a table goes in as a table in the cell)
    const runs = remap(own.runs).filter((r) => !b || r.obj === undefined || !NOT_IN_CELL.includes(objects[r.obj]?.kind));
    const leftOut = (): void => { if (b) this.sayLeftOut(own, 'cell', (id) => !NOT_IN_CELL.includes(own.objects[id]?.kind)); };
    // (nothing to put in, as from a shape or text box alone: said, and the cell's selected text stays; not said in a document protected from it)
    if (b ? !runs.some((r) => r.text) : !runs.length) { if (!f.t.protect || f.t.protect.edit === 'trackedChanges') leftOut(); return; }
    // (only the figures and fields placed join the document: none left over that nothing shows)
    const placed = usedObjects({ objects, runs });
    const left = new Set([...ids.values()].filter((id) => !placed.has(id) && !f.t.objects[id]));
    for (const id of left) delete objects[id];
    // (a reference to a caption left out points at nothing: pastedTarget)
    for (const id of left.size ? placed : []) { const o = objects[id]; if (o?.kind === 'ref' && left.has(o.target)) objects[id] = { ...o, target: -1 }; }
    // references cited by pasted citations join the list (unless it has them; not those copied only for a
    // bibliography's entries)
    // (by the pasted citations only, not the document's own: one of these citing a reference deleted from the list
    // doesn't bring it back from a bibliography's copy; outside review of #1287)
    const cited = new Set([...placed].flatMap((id) => { const o = objects[id]; return o?.kind === 'cite' ? o.refs : []; }));
    const have = new Set((f.t.references ?? []).map((r) => r.id));
    const adding = (own.references ?? []).filter((r) => !have.has(r.id) && cited.has(r.id));
    const next = this.withoutLeft({ ...f.t, objects, ...(adding.length ? { references: [...(f.t.references ?? []), ...adding] } : {}) } as DocText, own, moved);
    if (b) {
      if (!this.pasteWith(next, () => {
        f.joinBox(() => this.pasteMarked(f, b.ed, runs, own.paras, moved, 'edit'));
        b.recorded = false;
      })) return;
      this.cellAgain();
      leftOut();
      return;
    }
    const ed = f.ed;
    this.pasteWith(next, () => this.pasteMarked(f, ed, runs, own.paras, moved, null));
  }

  // ---------------------------------------------------------------- views (View > Views, Split, Read Mode)

  private setupView(v: DocView): void {
    v.overlay = () => this.overlay(v);
    v.onMove = () => {
      if (v === this.inPlace?.v) this.inPlace.place.moved();
      if (v === this.view) this.placeInput();
      this.showZoom();
      if (v === this.views[0]) { this.comments?.place(); this.ruler?.update(); }
      if (this.reading) this.showReadPages();
    };
    v.onResize = () => { if (v === this.views[0]) this.fitSheet(); };
    // Settings ▸ Preferences: crop marks and the white space between pages
    v.cropMarks = docPagePrefs.cropMarks;
    v.hideSpace = !docPagePrefs.whiteSpace;
    // (the Convert to Figures preview, when it shows, in a pane split off too)
    v.proposals = this.views[0]?.proposals ?? null;
    this.views.push(v);
    if (this.host.ink) this.inks.set(v, this.inkOn(v, this.host.ink));
  }

  /** The Draw tab's tools on each pane's pages. */
  private inks = new Map<DocView, PageInk>();

  /** The ink of the pane worked in (null: this can't be drawn on). */
  get pageInk(): PageInk | null { return this.inks.get(this.view) ?? null; }

  /** Whether the pages can be drawn on: in Print Layout, which has the places ink is kept at. */
  canInk(): boolean { return !!this.file && !this.reading && !this.inPlace && !continuous(this.file.view.kind); }

  private inkOn(v: DocView, pens: InkPens): PageInk {
    const change = (label: string, how: (d: WithCaret, lay: DocLayout) => WithCaret | null) => {
      const f = this.file;
      if (!f) return;
      const lay = f.layout(), ed = f.ed;
      const d = how({ t: f.t, anchor: ed.anchor, focus: ed.focus }, lay);
      // (the page stays where it is, wherever the caret is in the text)
      if (d && d.t !== f.t) this.stayPut(() => ed.update(d.t, label, d.anchor, d.focus));
    };
    return new PageInk({
      el: v.scroller,
      ready: () => this.canInk(),
      page: () => this.file,
      waiting: () => !!this.painter || !!this.placeNext || !!this.tables.painting,
      begin: () => { this.closeMenu(); this.activate(v); this.stopBox(); this.focus(); },
      on: (x, y) => v.onPage(x, y),
      toPage: (x, y) => v.toDoc(x, y),
      toClient: (p) => { const at = v.toScreen(p.x, p.y), r = v.scroller.getBoundingClientRect(); return { x: at.x + r.left, y: at.y + r.top }; },
      scale: () => v.zoom,
      lines: () => (this.file ? inkOnPages(this.file.t, this.file.layout()) : []),
      add: (s, pasted) => {
        const had = new Set(Object.keys(this.file?.t.objects ?? {}));
        change(pasted ? 'Paste Ink' : s[0].tool === 'highlighter' ? 'Highlighter' : 'Pen', (d, lay) => addInk(d, lay, ...s));
        return Object.keys(this.file?.t.objects ?? {}).filter((id) => !had.has(id)).map(Number);
      },
      snap: (stroke, look) => {
        const f = this.file, t = f && highlightUnder(f.t, f.layout(), stroke, look.color, f.ed.track?.() ?? null);
        if (!f || !t) return false;
        const was = f.t;
        change('Highlight', (d) => ({ ...d, t }));
        return f.t !== was;
      },
      remove: (ids) => change('Erase Ink', (d) => removeInk(d, ids)),
      move: (ids, dx, dy) => change('Move', (d, lay) => moveInk(d, lay, ids, dx, dy)),
      recolor: (ids, patch) => change(patch.color ? 'Ink Color' : patch.width ? 'Ink Thickness' : 'Ink Transparency', (d) => ({ ...d, t: recolorInk(d.t, ids, patch) })),
      lookOf: (id) => { const o = this.file?.t.objects[id]; return isInkObject(o) ? inkObjectLook(o) : null; },
      preview: (p) => { v.inkPreview = p; v.redraw(); },
      zoom: (k, x, y) => { const r = v.scroller.getBoundingClientRect(); v.setZoom(v.zoom * k, { x: x - r.left, y: y - r.top }); },
    }, pens);
  }

  /** Convert Ink with AI: what was read from ink as a drawing in its place, one for each page it is on, in front of the text. */
  convertInk(things: InkThing[], ink: number[]): boolean {
    const f = this.file;
    if (!f || !this.canInk()) return false;
    const ed = f.ed, lay = f.layout(), was = f.t;
    const drawings = byPage(lay, things).flatMap(({ page, things: its }) => {
      const doc = new Doc();
      doc.style = { ...f.t.drawingStyle };
      doc.edit('Convert Ink', () => { drawThings(doc, its); });
      const contents = doc.contents(), box = figures.record(contents, f.t.drawingStyle).pic?.box;
      if (!box) return [];
      // (one wider than the text is shown as wide as that: its middle stays where the ink's was, unless it would pass the edge of the page there)
      const k = Math.min(1, lay.textW / (box.x2 - box.x1)), x = (box.x1 + box.x2) / 2, y = (box.y1 + box.y2) / 2;
      return [{ contents, box: ontoPage({ x1: x + (box.x1 - x) * k, y1: y + (box.y1 - y) * k, x2: x + (box.x2 - x) * k, y2: y + (box.y2 - y) * k }, page) }];
    });
    if (!drawings.length) return false;
    const d = drawingsForInk({ t: was, anchor: ed.anchor, focus: ed.focus }, lay, ink, drawings);
    this.stayPut(() => ed.update(d.t, 'Convert Ink', d.anchor, d.focus));
    // (a protected document turned it away, and said so)
    if (f.t === was) return false;
    this.pageInk?.clear();
    return true;
  }

  /** The Draw tab's tool changed. */
  inkTool(): void { for (const i of this.inks.values()) i.refresh(); }

  /** Work in this pane (the other one of a split keeps its place). */
  private activate(v: DocView): void {
    if (this.view === v) return;
    this.view = v;
    // the hidden text field goes with the caret
    const focused = document.activeElement === this.ta;
    v.host.append(this.ta);
    if (focused) this.focus();
    this.placeInput();
    this.showZoom();
    this.redraw();
  }

  /** Draw every pane again. */
  redraw(): void {
    for (const v of this.views) v.redraw();
  }

  private sizeSpaces(): void {
    for (const v of this.views) v.sizeSpace();
  }

  /** Web Layout and Outline wrap the text to the window: keep the width they wrap to the window's. */
  private fitSheet(): void {
    const f = this.file;
    if (!f) return;
    const v = f.view;
    if (v.kind !== 'web' && v.kind !== 'outline') return;
    const w = this.views[0].sheetWidth();
    if (Math.abs((v.width ?? 0) - w) < 1) return;
    f.view = { ...v, width: w };
  }

  /** View > Views: show the document another way (the text is the same in every view). */
  private setViewKind(kind: DocViewKind): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const was = f.view;
    if (was.kind === 'read' && kind !== 'read') this.stopReading();
    if (was.kind === kind) {
      // Read Mode's button again: back to Print Layout
      if (kind === 'read') this.setViewKind('print');
      return;
    }
    f.view = { kind, outline: was.outline ?? (kind === 'outline' ? newOutline() : undefined) };
    this.fitSheet();
    if (kind === 'read') this.startReading();
    else {
      for (const v of this.views) {
        // the views without pages start at a size to read (Multiple Pages may have left the zoom small)
        if (continuous(kind) && v.zoom < ACTUAL * 0.75) v.setZoom(ACTUAL);
        v.sizeSpace();
        v.redraw();
      }
      if (continuous(kind)) this.view.scroller.scrollLeft = 0;
    }
    this.lastFocus = f.ed.focus;
    this.showViewKind();
    this.changed('selection');
  }

  /** The view buttons and menu items show the view and the page arrangement; the Outlining tab shows in Outline. */
  private showViewKind(): void {
    this.showRuler();
    const f = this.file;
    if (!f) return;
    const kind = f.view.kind;
    const set = (cmd: string, on: boolean) => {
      for (const b of document.querySelectorAll<HTMLElement>(`[data-doc="${cssEscape(cmd)}"]`)) if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(on));
      // the menus' radio items; a button elsewhere that runs a command of the same name (Presentation's
      // View ▸ Outline View) is not this view's, and aria-checked is not allowed on a button
      tickMenuItems(document, { [cmd]: on }, ':is([role="menuitemradio"], [role="menuitemcheckbox"])');
    };
    for (const [cmd, k] of Object.entries(VIEW_COMMANDS)) set(cmd, k === kind);
    const pages = !continuous(kind) && kind !== 'read';
    set('view-vertical', pages && !this.view.sideways);
    set('view-sideways', pages && this.view.sideways);
    set('view-multiple', pages && this.view.perRow > 1);
    set('view-split', !!this.split);
    const tab = this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="outlining"]');
    if (tab) {
      tab.hidden = kind !== 'outline';
      if (kind === 'outline' && this.outlineTabFor !== f) { this.outlineTabFor = f; tab.click(); }
      if (kind !== 'outline') {
        if (this.outlineTabFor && tab.getAttribute('aria-selected') === 'true') this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="home"]')?.click();
        this.outlineTabFor = null;
      }
    }
    for (const x of this.views) x.host.classList.toggle('doc-endless', continuous(kind));
    this.updateOutlineRibbon();
  }

  /** Vertical, Side to Side, Multiple Pages and One Page: how the pages are laid out (in Print Layout). */
  private arrange(sideways: boolean, perRow: number, fit: boolean): void {
    const f = this.file;
    if (!f) return;
    if (f.view.kind !== 'print') this.setViewKind('print');
    const v = this.view;
    const page = v.currentPage();
    v.sideways = sideways;
    v.perRow = sideways ? 1 : perRow;
    v.sizeSpace();
    if (fit) v.fitPages();
    v.scrollToPage(sideways ? page - (page % 2) : page);
    v.redraw();
    this.showViewKind();
    this.changed('selection');
  }

  /** View > Document > Split Window: a second pane under the first, on the same document, scrolled on its own. */
  private setSplit(on: boolean): void {
    if (on === !!this.split) return;
    const main = this.views[0];
    if (on) {
      const bar = document.createElement('div');
      bar.className = 'doc-split-bar';
      bar.title = 'Drag to move the split; double-click to remove it';
      const host = document.createElement('div');
      host.className = 'doc-host doc-host-2';
      main.host.after(bar, host);
      const v = new DocView(host);
      v.file = this.file;
      this.setupView(v);
      // the new pane looks as the first one does now (View Gridlines, hidden white space, crop marks, Show/Hide ¶)
      v.gridlines = main.gridlines;
      v.hideSpace = main.hideSpace;
      v.cropMarks = main.cropMarks;
      v.showMarks = main.showMarks;
      this.wirePointer(v);
      this.split = { view: v, host, bar };
      bar.addEventListener('pointerdown', (e) => {
        // (the main button only: a right-click, or Control-click on a Mac, doesn't move the split)
        if (!dragPress(e)) return;
        e.preventDefault();
        bar.setPointerCapture(e.pointerId);
        const pane = bar.parentElement!.getBoundingClientRect();
        const move = (ev: PointerEvent) => {
          const below = Math.max(60, Math.min(pane.height - 100, pane.bottom - ev.clientY - 28));
          host.style.flexBasis = `${below}px`;
        };
        // (a cancelled pointer or lost capture ends the drag as a release does)
        const up = () => {
          bar.removeEventListener('pointermove', move);
          bar.removeEventListener('pointerup', up);
          bar.removeEventListener('pointercancel', up);
          bar.removeEventListener('lostpointercapture', up);
          this.focus();
        };
        bar.addEventListener('pointermove', move);
        bar.addEventListener('pointerup', up);
        bar.addEventListener('pointercancel', up);
        bar.addEventListener('lostpointercapture', up);
      });
      bar.addEventListener('dblclick', () => this.setSplit(false));
      main.resize();
      v.resize();
      v.zoom = main.zoom;
      v.sizeSpace();
      v.scroller.scrollTop = main.scroller.scrollTop;
      v.scroller.scrollLeft = main.scroller.scrollLeft;
      v.redraw();
    } else {
      const sp = this.split!;
      if (this.view === sp.view) this.activate(main);
      this.views = this.views.filter((x) => x !== sp.view);
      this.inks.delete(sp.view);
      sp.view.file = null;
      sp.view.destroy();
      sp.bar.remove();
      sp.host.remove();
      this.split = null;
      main.resize();
    }
    this.showViewKind();
  }

  // Read Mode: the pages two at a time, filling the window with nothing else, turned with the keys or the wheel

  private startReading(at?: number): void {
    const f = this.file;
    if (!f) return;
    this.setSplit(false);
    const v = this.views[0];
    this.activate(v);
    this.readWas ??= { zoom: v.zoom, perRow: v.perRow, sideways: v.sideways };
    // (coming back to this tab: the page that was being read, not what the scroll says)
    const page = at !== undefined ? Math.max(0, Math.min(f.layout().pages.length - 1, at)) : v.currentPage();
    this.reading = true;
    document.body.classList.add('doc-reading');
    document.querySelector<HTMLElement>('#doc-readbar')!.hidden = false;
    v.scroller.classList.add('doc-turning');
    v.sideways = true;
    v.perRow = 1;
    v.turnPages = (dir) => this.turn(dir);
    // only the two pages being read: the next one doesn't peek in at the edge
    v.shownPages = (i) => i === this.readPage || (i === this.readPage + 1 && (this.file?.layout().pages.length ?? 0) > 1);
    v.resize();
    v.fitPages();
    this.readPage = page - (page % 2);
    v.scrollToPage(this.readPage);
    this.showReadPages();
    this.focus();
  }

  private stopReading(): void {
    if (!this.reading) return;
    const v = this.views[0];
    this.reading = false;
    document.body.classList.remove('doc-reading');
    document.querySelector<HTMLElement>('#doc-readbar')!.hidden = true;
    v.scroller.classList.remove('doc-turning');
    v.turnPages = null;
    v.shownPages = null;
    const w = this.readWas;
    this.readWas = null;
    const page = this.readPage;
    if (w) {
      v.perRow = w.perRow;
      v.sideways = w.sideways;
      v.resize();
      v.setZoom(w.zoom);
    }
    v.scrollToPage(page);
  }

  /** Read Mode: the next two pages, or the two before (-1). */
  private turn(dir: 1 | -1 | 'first' | 'last'): void {
    const lay = this.file?.layout();
    if (!lay) return;
    const n = lay.pages.length;
    const step = n > 1 ? 2 : 1;
    let p = dir === 'first' ? 0 : dir === 'last' ? n - 1 : this.readPage + dir * step;
    p = Math.max(0, Math.min(n - 1, p));
    p -= p % step;
    this.readPage = p;
    this.views[0].scrollToPage(p);
    this.views[0].redraw();
    this.comments.place();
    this.showReadPages();
  }

  private showReadPages(): void {
    const lay = this.file?.layout();
    const el = document.querySelector<HTMLElement>('#doc-read-pages');
    if (!lay || !el) return;
    const n = lay.pages.length;
    const a = this.readPage + 1, b = Math.min(n, this.readPage + 2);
    el.textContent = n > 1 && b > a ? `Pages ${a}–${b} of ${n}` : `Page ${a} of ${n}`;
  }

  /** Read Mode's keys: the arrows, Page Up and Down, Space, Home and End turn the pages; Esc goes back to Print Layout. */
  private readingKey(e: KeyboardEvent): void {
    const ctrl = isMac ? e.metaKey : e.ctrlKey;
    const k = e.key;
    if (ctrl && (k.toLowerCase() === 'c' || k.toLowerCase() === 'a')) {
      if (k.toLowerCase() === 'a') { e.preventDefault(); this.ed.selectAll(); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); this.setViewKind('print'); return; }
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(k)) { e.preventDefault(); this.turn(1); return; }
    if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(k)) { e.preventDefault(); this.turn(-1); return; }
    if (k === 'Home' || k === 'End') { e.preventDefault(); this.turn(k === 'Home' ? 'first' : 'last'); return; }
    // the app's own keys (Save, Print…) still work; typing doesn't
    if ((e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(k)) && this.host.key(e)) { e.preventDefault(); return; }
    if (k.length === 1 || k === 'Enter' || k === 'Backspace' || k === 'Delete' || k === 'Tab') e.preventDefault();
  }

  // Outline: headings by level, folded and moved as blocks

  private outline(): OutlineState {
    return this.file?.view.outline ?? newOutline();
  }

  private setOutline(o: OutlineState): void {
    const f = this.file;
    if (!f) return;
    f.view = { ...f.view, outline: o };
    this.sizeSpaces();
    this.changed('selection');
  }

  /** A click on a heading's mark: the heading and everything under it picked; on body text, its paragraph. */
  private pickOutline(p: number): void {
    const f = this.file!;
    const text = f.ed.text;
    const last = Math.max(lastLineOf(f.t, p), subtreeEnd(levelsOf(f.t), p) - 1);
    f.ed.select(paraRange(text, p).start, paraRange(text, last).end);
  }

  /** A double-click on a heading's mark: fold it, or unfold it. */
  private outlineFold(p: number): void {
    const f = this.file!;
    if (!canFold(f.t, p)) return;
    f.ed.setCaret(paraRange(f.ed.text, p).end);
    this.setOutline(toggleFold(this.outline(), p));
  }

  /**
   * Paragraph styles and levels are for the document's own text. In a table cell, text box, note or
   * header it says so and gives true: the paragraph the text's caret was left in is not the one meant.
   */
  private styleInBox(): boolean {
    if (!this.file?.box) return false;
    this.host.flash(STYLE_IN_BOX, 7000);
    return true;
  }

  /** The Outlining tab's Level: the paragraphs picked become headings of a level, or body text (0). */
  private setOutlineLevel(L: number): void {
    const f = this.file;
    if (!f) return;
    if (this.styleInBox()) { this.focus(); this.updateOutlineRibbon(); return; }
    const [a, b] = f.ed.selectedParas();
    const id = L ? `Heading${L}` : 'Normal';
    // (a heading with a line break in it whole, as Outline shows it)
    f.ed.update(setParaStyle(withHeadings(f.t), firstLineOf(f.t, a), lastLineOf(f.t, b), id), 'Outline Level');
  }

  private outlineCommand(cmd: string): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const ed = f.ed;
    const [a, b] = ed.selectedParas();
    const o = this.outline();
    const level = /^outline-level-(\d)$/.exec(cmd);
    if (level) { this.setOutline({ ...o, level: Number(level[1]) }); return; }
    switch (cmd) {
      case 'outline-promote': case 'outline-demote': case 'outline-heading1': case 'outline-body': {
        const op = cmd.slice('outline-'.length) as OutlineOp;
        const names: Record<OutlineOp, string> = { promote: 'Promote', demote: 'Demote', heading1: 'Promote to Heading 1', body: 'Demote to Body Text' };
        ed.update(changeLevel(f.t, o, a, b, op), names[op]);
        break;
      }
      case 'outline-up': case 'outline-down': {
        const r = moveParas(f.t, o, a, b, cmd === 'outline-up' ? -1 : 1);
        if (!r) break;
        const before = paraRange(ed.text, a).start;
        const anchor = ed.anchor - before, focus = ed.focus - before;
        const text = rt.plainText(r.t.runs);
        const start = paraRange(text, r.first).start;
        // the folded headings move with their paragraphs
        this.movingFolds(r.moved, () => { ed.update(r.t, cmd === 'outline-up' ? 'Move Up' : 'Move Down', start + anchor, start + focus); });
        break;
      }
      case 'outline-expand': case 'outline-collapse':
        this.setOutline(foldHeadings(f.t, o, a, b, cmd === 'outline-collapse'));
        break;
      case 'outline-all': this.setOutline({ ...o, level: 0, collapsed: [] }); break;
      case 'outline-first': this.setOutline({ ...o, firstLine: !o.firstLine }); break;
      case 'outline-format': this.setOutline({ ...o, formatting: !o.formatting }); break;
    }
  }

  /** A change that moves paragraphs (`moved`: where each goes): Outline's folded headings go with theirs, and back with Undo. */
  private movingFolds(moved: (p: number) => number, change: () => void): void {
    const f = this.file!;
    const from = f.t, view = f.view, o = view.outline;
    if (o) f.view = { ...view, outline: { ...o, collapsed: o.collapsed.map(moved).sort((x, y) => x - y) } };
    change();
    // (turned away in a protected document: nothing moved, the folds neither)
    if (f.t === from) f.view = view; else this.foldMoves.set(f.t, { from, moved });
  }

  private updateOutlineRibbon(): void {
    const f = this.file;
    if (!f || f.view.kind !== 'outline') return;
    const o = this.outline();
    const r = this.ribbon;
    const level = r.querySelector<HTMLSelectElement>('#doc-outline-level');
    const L = outlineLevel(f.t, f.ed.currentPara());
    if (level && document.activeElement !== level) level.value = String(L);
    if (level) {
      level.disabled = !!f.box;
      level.title = f.box ? STYLE_IN_BOX : 'The outline level of the paragraph';
    }
    const show = r.querySelector<HTMLSelectElement>('#doc-outline-show');
    if (show && document.activeElement !== show) show.value = String(o.level);
    const fmt = r.querySelector<HTMLInputElement>('#doc-outline-format');
    if (fmt) fmt.checked = o.formatting;
    const first = r.querySelector<HTMLInputElement>('#doc-outline-first');
    if (first) first.checked = o.firstLine;
  }

  /**
   * Outline: the caret never stays in text folded out of sight. It steps over it in the
   * direction it was going (to the next paragraph shown, or the end of the one before).
   * True when it moved.
   */
  private snapShown(): boolean {
    const f = this.file;
    if (!f || f.box || f.view.kind !== 'outline') return false;
    const ed = f.ed;
    if (ed.composing !== null) return false;
    const lines = f.layout().text.lines;
    const at = ed.focus;
    if (!lines.length || lines.some((l) => at >= l.start && at <= l.end)) { this.lastFocus = at; return false; }
    const fwd = at >= this.lastFocus;
    let to: number;
    if (fwd) { const l = lines.find((x) => x.start > at); to = l ? l.start : lines[lines.length - 1].end; }
    else { const l = [...lines].reverse().find((x) => x.end < at); to = l ? l.end : lines[0].start; }
    this.lastFocus = to;
    ed.select(ed.collapsed ? to : ed.anchor, to);
    return true;
  }

  /**
   * Outline showing a level no heading has: nothing of the text shows, so what was just typed or
   * pasted (at the empty line, into the last paragraph) would go unseen. Every level is shown then.
   * So are all lines, with Show First Line Only on and the text typed past a paragraph's first line.
   */
  private showTyped(): void {
    const f = this.file;
    if (!f || f.box || f.view.kind !== 'outline') return;
    const o = this.outline(), at = f.ed.focus;
    // (typed past the one line of its paragraph that shows, or on a new line of it after Shift+Enter: all lines are shown then)
    if (o.firstLine && f.ed.composing === null && !hiddenParas(f.t, o).has(paraAt(f.ed.text, at)) && !f.layout().text.lines.some((l) => at >= l.start && at <= l.end)) {
      f.view = { ...f.view, outline: { ...o, firstLine: false } };
      this.host.flash('What you typed is past the first line, so all lines are shown now.');
      return;
    }
    if (!o.level || hiddenParas(f.t, o).size < paraCount(f.ed.text)) return;
    f.view = { ...f.view, outline: { ...o, level: 0, collapsed: [], firstLine: false } };
    this.host.flash(`No heading has the level shown, so every level is shown now${o.firstLine ? ', with all its lines' : ''}.`);
  }

  /** Outline: folded headings stay on their paragraphs when paragraphs are added or taken away before them. */
  private keepFolds(): void {
    const f = this.file;
    if (!f) return;
    const n = paraCount(f.ed.text);
    const d = n - this.paraCountWas;
    this.paraCountWas = n;
    const was = this.foldsText;
    this.foldsText = f.t;
    const o = f.view.outline;
    // Undo or Redo of Move Up or Move Down: the folded headings go back, or move again, with their paragraphs
    const undone = was ? this.foldMoves.get(was) : undefined, redone = this.foldMoves.get(f.t);
    if (o?.collapsed.length && was && (undone?.from === f.t || redone?.from === was)) {
      const folded = new Set(o.collapsed);
      const ps = Array.from({ length: n }, (_, p) => p);
      const collapsed = undone?.from === f.t ? ps.filter((p) => folded.has(undone.moved(p))) : o.collapsed.map(redone!.moved).sort((x, y) => x - y);
      f.view = { ...f.view, outline: { ...o, collapsed } };
      return;
    }
    if (!d || !o?.collapsed.length) return;
    const at = paraAt(f.ed.text, f.ed.start) - Math.max(d, 0);
    f.view = { ...f.view, outline: shiftFolds(o, at, d) };
  }

  // ---------------------------------------------------------------- links and bookmarks

  /** The link under a point of the page: in the text box or cell being typed into, else in the body. `over`: only in the texts of these boxes and shapes, as they cover what is under them (coveredBy). */
  private linkAtPoint(p: { x: number; y: number }, over: number[] | null = null): string | null {
    const f = this.file;
    if (!f) return null;
    if (f.box && (!over || over.includes(f.box.id))) {
      const s = linkAtPoint(f.box.ed.layout(), f.box.ed.t.runs, p.x, p.y);
      if (s) return s.link;
    }
    // (in a table cell, text box or note not typed in too)
    let behind: string | null = null;
    for (const u of textsUnder(f.t, f.layout(), p)) {
      if (over && !over.includes(u.id)) continue;
      const s = linkAtPoint(u.lay, u.runs, u.x, u.y);
      if (!s) continue;
      // (a box behind the text: a link of the text drawn over it goes first)
      if (over || floatOf(f.t.objects[u.id])?.wrap !== 'behind') return s.link;
      behind ??= s.link;
    }
    if (over) return null;
    const lay = f.layout().text;
    return linkAtPoint(lay, f.t.runs, p.x, p.y)?.link ?? shownLinkAt(lay, p.x, p.y) ?? behind;
  }

  /** The SI field or linked compound number under a point of the page: in the text, or in a table cell, text box or note (`over`: as for linkAtPoint). */
  private siFieldAt(f: DocFile, p: { x: number; y: number }, over: number[] | null = null): number | null {
    if (!f.t.siLink || f.box?.hf) return null;
    let behind: number | null = null;
    for (const u of textsUnder(f.t, f.layout(), p)) {
      if (over && !over.includes(u.id)) continue;
      const id = DocSiUI.fieldAt(u.lay, f.t, u.x, u.y, f.gone);
      if (id === null) continue;
      // (one in a box behind the text: the text's own over it goes first, as with links)
      if (over || floatOf(f.t.objects[u.id])?.wrap !== 'behind') return id;
      behind ??= id;
    }
    if (over) return null;
    return DocSiUI.fieldAt(f.layout().text, f.t, p.x, p.y, f.gone) ?? behind;
  }

  /** Insert > Link (Ctrl+K): link the selection, change the link the caret is in, or type a new one. */
  private async editLink(): Promise<void> {
    const f = this.file;
    if (!f || this.reading) return;
    const ed = this.ed;
    const here = ed.linkHere();
    const range = here && ed.collapsed ? here : { start: ed.start, end: ed.end };
    // (the link's text as it reads: text a tracked change deleted is left out, else the window shows old and new run together)
    const shown = rt.plainText(shownOnly({ runs: rt.sliceRuns(ed.t.runs, range.start, range.end), paras: [] }, { mode: 'none' }).runs);
    const got = await askLink({
      text: /[\n\uFFFC]/.test(shown) ? null : shown, link: here?.link,
      places: docPlaces(f.t), placeTitle: 'Place in this document',
    });
    this.focus();
    if (!got || this.file !== f) return;
    if ('remove' in got) { ed.removeLink(); return; }
    let link = got.link;
    // a heading gets a hidden bookmark for the link to find it by (the bookmark and the link are one step of Undo)
    f.ed.together(() => {
      if (link.startsWith('#heading:')) {
        const placed = placeLink(f.t, link);
        link = placed.link;
        f.ed.update({ ...f.t, paras: placed.t.paras }, 'Bookmark');
      }
      // (the text left as it read: only the address changes, the text and its tracked changes kept)
      ed.setLink(link, got.text === shown ? undefined : got.text);
    });
  }

  /** Go to a place in the document a link points to (#name); false when there is no such bookmark. */
  goToPlace(link: string): boolean {
    const f = this.file;
    if (!f || !link.startsWith('#')) return false;
    const para = bookmarkPara(f.t, link.slice(1));
    if (para < 0) return false;
    if (f.box) this.stopBox();
    const at = paraRange(f.ed.text, para).start;
    f.ed.setCaret(at);
    // (one in a table's cell, a text box or a note: the caret goes to its paragraph there, as in Word)
    const inner = this.reading ? null : bookmarkInner(f.t, link.slice(1));
    if (inner && (inner.cell ? this.startCell(inner.id, inner.cell.r, inner.cell.c, 'start') : this.startBox(inner.id))) this.ed.setCaret(paraRange(this.ed.text, inner.para).start);
    this.revealCaret();
    this.focus();
    return true;
  }

  /** A place's name for a link's tooltip. */
  placeName(link: string): string | null {
    return this.file ? placeName(this.file.t, link) : null;
  }

  /** Insert > Document > Bookmark: name the paragraph the caret is in, or go to or delete a bookmark. */
  private async bookmarkDialog(): Promise<void> {
    const f = this.file;
    if (!f || this.reading) return;
    if (f.box) { this.host.flash('Bookmarks go in the body of the document: click outside the text box or table first.'); return; }
    const marks = bookmarksOf(f.t).filter((b) => !b.name.startsWith('_'));
    const para = paraAt(f.ed.text, f.ed.start);
    const here = marks.find((b) => b.para === para && !b.hf);
    const got = await ask('Bookmark', [
      { name: 'name', label: 'Bookmark name', value: here?.name ?? '', placeholder: 'Results', suggestions: marks.map((b) => b.name),
        help: 'Names the paragraph the cursor is in, so a link (Insert ▸ Link ▸ Place in this document) can go to it. Type a name already used to go to it or delete it.' },
      { name: 'what', label: 'Action', value: 'add', options: [{ value: 'add', label: 'Add here' }, { value: 'go', label: 'Go to' }, { value: 'delete', label: 'Delete' }] },
    ], { ok: 'OK', className: 'bookmark-ask' });
    this.focus();
    if (!got || this.file !== f) return;
    const typed = got.name.trim();
    if (!typed) return;
    // (a bookmark there is by that name as it is: one from another program's file can have a space or a hyphen, or start with a digit)
    const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
    const there = (marks.find((b) => b.name === got.name) ?? marks.find((b) => b.name === typed))?.name ?? marks.find((b) => plain(b.name) === plain(typed))?.name;
    // (put here again, one whose name is a valid one takes its capitals as typed now)
    const name = there !== undefined && !(got.what === 'add' && bookmarkName(there) === there) ? there : bookmarkName(typed);
    if (got.what === 'go') { if (this.goToPlace(`#${name}`)) this.left = null; else this.host.flash(`There is no bookmark called ${name}.`); return; }
    if (got.what === 'delete') {
      if (bookmarkPara(f.t, name) < 0) { this.host.flash(`There is no bookmark called ${name}.`); return; }
      // (a protected document can refuse the change: it says so itself, and nothing was done; so for the other commands that tell what they did)
      if (!f.ed.update(removeBookmark(f.t, name), 'Delete Bookmark')) return;
      this.host.flash(`Bookmark ${name} deleted (links to it no longer go anywhere).`);
      return;
    }
    if (!f.ed.update(addBookmark(f.t, para, name), 'Bookmark')) return;
    this.host.flash(plain(name) === plain(typed) ? `Bookmark ${name} added.` : `Bookmark ${name} added (a bookmark's name is letters, digits and underscores).`);
  }

  // ---------------------------------------------------------------- the mouse

  private wirePointer(v: DocView): void {
    const s = v.scroller;
    // (what is clicked is on the screen already: picking it doesn't scroll the window)
    s.addEventListener('pointerdown', (e) => { this.left = null; if (e.button === 0) this.activate(v); this.stayPut(() => this.pointerDown(e)); });
    const hoverMove = (e: PointerEvent) => {
      // the mouse over the other pane: its own cursor (the pane being worked in stays the same)
      if (this.dragging || v === this.view) { this.pointerMove(e); return; }
      const was = this.view;
      this.view = v;
      try { this.pointerMove(e); } finally { this.view = was; }
    };
    // (the pointer last seen over this pane: scrolling or zooming under a still mouse brings the
    // page or the grey under it, so its pointer is worked out again then)
    let last: PointerEvent | null = null;
    s.addEventListener('pointermove', (e) => { last = e; hoverMove(e); });
    s.addEventListener('pointerleave', () => { last = null; });
    s.addEventListener('scroll', () => { if (last && !this.dragging) hoverMove(last); });
    // (letting go puts what was dragged where the pointer is, on the screen: nothing scrolls)
    s.addEventListener('pointerup', (e) => this.stayPut(() => {
      const d = this.dragging;
      this.dragging = null;
      try { s.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
      if (d?.kind === 'move' && this.view.sketch) { this.view.sketch = null; this.view.redraw(); }
      if (d?.kind === 'move' && this.upDownFixed([d.float, ...d.others.map(([, fl]) => fl)])) {
        const p = this.view.toDoc(e.clientX, e.clientY), down = Math.abs(p.y - d.from.y);
        if (down * this.view.zoom >= 3 && down > Math.abs(p.x - d.from.x)) this.host.flash('This figure is placed on the printed page. Use Print Layout to move it up or down.');
      }
      // (a group's other members too, to the same paragraph as the one dragged, so the group moves with the text as one)
      // (dropped on another page than its paragraph's: to a paragraph there)
      if (d?.kind === 'move' && d.moved && !this.dropOnPage(d.id, d.boxes, d.from, d.to)) this.reanchor(d.id, d.others.map(([x]) => x), this.draggedBoxes(d));
      if (d?.kind === 'offer') this.figureOffer.up();
      if (d?.kind === 'figure') { this.view.sketch = null; if (d.geo) this.placeShape(d.geo, rectOf(d.from, d.to)); else this.insertFigure(rectOf(d.from, d.to)); }
      if (d?.kind === 'inline') this.dropInline(d.id, d.to);
      if (d?.kind === 'column') { if (d.moved) this.dropColumn(d.edge, d.dx * d.by); else { this.pointerDown(d.press, true); this.dragging = null; } }
      if ((d?.kind === 'text' || d?.kind === 'box') && this.painter && this.file && !this.reading) { const paint = this.painter; if (!this.onBlock(paint)) paint(this.ed); }
    }));
    // (a pointer the system takes over, a palm or a gesture: the drag ends where it is, with no drop)
    s.addEventListener('pointercancel', (e) => {
      const d = this.dragging;
      if (!d) return;
      this.dragging = null;
      try { s.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
      if (d.kind === 'offer') this.figureOffer.up();
      if (d.kind === 'figure' || d.kind === 'move') { this.view.sketch = null; this.view.redraw(); }
      if (d.kind === 'inline' || d.kind === 'column') this.redraw();
    });
    // (what is double-clicked is on the screen: nothing it does scrolls the window)
    s.addEventListener('dblclick', (e) => this.stayPut(() => {
      const f = this.file;
      if (!f || this.reading) return;
      this.activate(v);
      // between pages: hide the white space, or show it again (Word's double-click)
      const space = this.view.spaceAt(e.clientX, e.clientY);
      if (space) { e.preventDefault(); this.setHideSpace(space === 'hide', e.clientY); return; }
      if (f.box?.hf) {
        e.preventDefault();
        // in a header or footer: the word (or its figure) was picked; in the document's text: back to it, the caret there
        if (this.view.hfAt(e.clientX, e.clientY) || this.figureInHf(e) !== null) return;
        this.stopBox();
        const p = this.view.toDoc(e.clientX, e.clientY);
        f.ed.setCaret(placeAt(f.layout().text, p.x, p.y));
        this.changed('selection');
        this.updateRibbon();
        return;
      }
      const id = this.objectAt(e.clientX, e.clientY);
      // the top or bottom margin of a page: its header or footer, to type into (as in Word)
      if (id === null && !f.box) {
        const at = this.view.hfAt(e.clientX, e.clientY);
        if (at) {
          e.preventDefault();
          // (the text keeps the caret it had before the first of the two clicks, and nothing in it is selected by them)
          const b = this.beforeClick;
          if (b?.f === f) f.ed.select(b.anchor, b.focus);
          this.startHf(at.page, at.kind, this.view.toDoc(e.clientX, e.clientY));
          return;
        }
      }
      if (id !== null && f.t.objects[id]?.kind === 'bib') { e.preventDefault(); void this.manageReferences(); return; }
      if (id !== null && f.t.objects[id]?.kind === 'toc') { e.preventDefault(); void this.tocOptions(id); return; }
      if (id !== null && f.t.objects[id]?.kind === 'tof') { e.preventDefault(); void this.tofOptions(id); return; }
      if (id !== null && f.t.objects[id]?.kind === 'index') { e.preventDefault(); void this.indexes.indexOptions(id); return; }
      if (id !== null && f.t.objects[id]?.kind === 'toa') { e.preventDefault(); void this.indexes.toaOptions(id); return; }
      if (id !== null && f.t.objects[id]?.kind === 'math') { e.preventDefault(); void this.editEquation(id); return; }
      const inner = f.box?.cell ? id : this.figureInBox(e.clientX, e.clientY);
      if (f.box && inner !== null && inner !== f.box.id) {
        // (a structure, a chart or an embedded file in the cell or text box opens as it does in the text)
        const here = f.t.objects[inner];
        if (here?.kind === 'drawing' || (here?.kind === 'picture' && (here.chart || here.embed))) { e.preventDefault(); this.editFigure(inner); return; }
      }
      // a word: the system's double-click (its own speed and distance) picks it when the clicks counted were too slow
      const word = (ed: TextEditing, o: number) => {
        if (!ed.collapsed) return;
        ed.selectWord(o);
        this.clicks.n = 2;
      };
      if (f.box) {
        e.preventDefault();
        if (id === null || id === f.box.id) {
          const p = this.view.toDoc(e.clientX, e.clientY), ed = f.box.ed, o = offsetAt(ed.layout(), p.x, p.y);
          // (a form field: its options, as in the text)
          const form = f.t.protect ? undefined : this.formAt(f, ed, p, o);
          if (form !== undefined) void this.indexes.formOptions(form); else word(ed, o);
        }
        return;
      }
      if (id !== null && f.t.objects[id]?.kind === 'textbox') { e.preventDefault(); this.startBox(id, this.view.toDoc(e.clientX, e.clientY)); return; }
      if (id !== null) { e.preventDefault(); this.editFigure(id); return; }
      // a citation: change what it cites
      const p = this.view.toDoc(e.clientX, e.clientY);
      const o = offsetAt(f.layout().text, p.x, p.y);
      for (const at of [o, o - 1]) {
        const obj = at >= 0 ? rt.sliceRuns(f.t.runs, at, at + 1)[0]?.obj : undefined;
        if (obj !== undefined && f.t.objects[obj]?.kind === 'form') {
          e.preventDefault();
          f.ed.select(at, at + 1);
          void this.indexes.formOptions(obj);
          return;
        }
        if (obj !== undefined && f.t.objects[obj]?.kind === 'cite') {
          e.preventDefault();
          f.ed.select(at, at + 1);
          void this.insertCitation();
          return;
        }
        // a footnote's number: to its text, as in Word
        if (obj !== undefined && f.t.objects[obj]?.kind === 'note') {
          e.preventDefault();
          this.startBox(obj);
          return;
        }
      }
      word(f.ed, o);
    }));
    s.addEventListener('contextmenu', (e) => {
      if (!this.file) return;
      this.activate(v);
      if (this.reading) return;
      const p = this.view.toDoc(e.clientX, e.clientY);
      const hit = this.objectAt(e.clientX, e.clientY);
      // in a table: into the cell clicked (unless a structure in the cell typed into is picked, or a
      // picture floating over the table was clicked)
      const cell = hit !== null && this.floatsOver(hit) ? null : this.cellAt(p);
      const b = this.file.box;
      // (cells dragged across stay chosen only when it is one of them that is clicked)
      const range = this.rangeNow();
      if (range && !(cell?.id === this.cellRange!.id && cell.r >= range.r0 && cell.r <= range.r1 && cell.c >= range.c0 && cell.c <= range.c1)) { this.cellRange = null; this.redraw(); }
      if (cell && !(b?.cell && b.id === cell.id && b.cell.r === cell.r && b.cell.c === cell.c)) this.startCell(cell.id, cell.r, cell.c, p);
      // in a footnote: typing there, so the menu is about it
      const over = hit !== null ? this.file.t.objects[hit] : undefined;
      // (a text box's too, as a click in it does, and one already picked stays picked; a shape's where the word clicked is underlined, picked or not, as a click only picks it)
      if (hit !== null && hit !== b?.id && (over?.kind === 'note' || (over?.kind === 'textbox' && !this.nearEdge(hit, p) && (over.geo ? this.slipAt(hit, p) : this.pickedObject() !== hit)))) this.startBox(hit, p);
      // a box typed in stays only when the pointer is in it: on the body's text, the menu is about the body (as a click there leaves the box)
      const box = this.file.box;
      if (box) {
        const inside = box.hf ? !!this.view.hfAt(e.clientX, e.clientY) || this.figureInHf(e) !== null
          : box.cell ? !!cell && cell.id === box.id && cell.r === box.cell.r && cell.c === box.cell.c : this.objectAt(e.clientX, e.clientY) === box.id;
        if (!inside) this.stopBox();
      }
      // (the offset in the text the pointer is on: the box's, when it is in one)
      const into = this.file.box ? this.file.box.ed.layout() : this.file.layout().text;
      const o = offsetAt(into, p.x, p.y);
      // (the Menu key's event is the typing field's: that menu is about the selection as it is)
      if (e.target !== this.ta) this.stayPut(() => this.pointMenuAt(this.file?.box?.hf ? this.figureInHf(e) : this.figureInBox(e.clientX, e.clientY) ?? hit, p)); // (a picture in a text box or note too)
      // (under a picture or filled shape the text can't be seen: the menu is not about a word or link there)
      const hidden = e.target !== this.ta && !this.file?.box && !!this.coveredBy(e.clientX, e.clientY);
      if (this.contextMenu(hidden ? -1 : o, e.clientX, e.clientY, hidden || e.target === this.ta ? undefined : p)) e.preventDefault();
    });
  }

  /** A right-click outside the selection: what is under the pointer (a figure, or the caret's place in the text) is what the menu works on, as in Word. */
  private pointMenuAt(hit: number | null, p: { x: number; y: number }): void {
    const f = this.file!;
    const ed = this.ed;
    const at = hit !== null && hit !== f.box?.id ? objectOffsets(ed.t.runs).get(hit) : undefined;
    if (at !== undefined) {
      if (at < ed.start || at >= ed.end) { ed.select(at, at + 1); this.changed('selection'); }
      return;
    }
    const lay = f.box ? ed.layout() : f.layout().text;
    const on = ([a, b]: [number, number]) => selectionRects(lay, a, b, true).some((r) => p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2);
    if (on([ed.start, ed.end])) return;
    // (text picked with Select Text with Similar Formatting: the place clicked is what Cut, Copy and Delete take,
    // and formatting still changes them all)
    const place = f.box ? undefined : this.similar?.ranges.find(on);
    if (place) { this.similar!.at = [place[0], place[1]]; ed.select(place[0], place[1]); return; }
    ed.setCaret(placeAt(lay, p.x, p.y));
  }

  /** The form field at a place in a cell or text box, selected: the one clicked on, or the nearest within 3 points, not one beside it in a wide cell nor one deleted or hidden by the markup view. */
  private formAt(f: DocFile, ed: TextEditing, p: { x: number; y: number }, o: number): number | undefined {
    const lay = ed.layout();
    let near: number | undefined, nearAt = 0;
    for (const at of [o, o - 1]) {
      const run = at >= 0 ? rt.sliceRuns(ed.t.runs, at, at + 1)[0] : undefined, obj = run?.obj;
      if (!run || obj === undefined || f.t.objects[obj]?.kind !== 'form' || parseRev(run.rev)?.kind === 'del' || f.gone?.(run)) continue;
      const a = caretPos(lay, at), b = caretPos(lay, at + 1, true), line = lay.lines[a.line], x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
      if (p.x < x1 - 3 || p.x > x2 + 3 || p.y < line.y - line.ascent - 3 || p.y > line.y + line.descent + 3) continue;
      if (p.x >= x1 && p.x <= x2) { ed.select(at, at + 1); return obj; }
      if (near === undefined) { near = obj; nearAt = at; }
    }
    if (near !== undefined) ed.select(nearAt, nearAt + 1);
    return near;
  }

  /** A figure, picture or text box of the document's own text floating on the page, not behind the text: over a table, it is what is clicked, not the cell. */
  private floatsOver(id: number, /** Where the text's objects are, when many are asked about. */ at?: () => ReadonlyMap<number, number>): boolean {
    const f = this.file!;
    const fl = floatOf(f.t.objects[id]);
    return !!fl && fl.wrap !== 'behind' && (at?.() ?? objectOffsets(f.t.runs)).has(id);
  }

  /**
   * When something floating over the text covers it under a point (client coordinates), so what is under it can't be
   * seen: the text boxes and shapes there down to the one that covers, whose own text shows (a picture or figure
   * covers too). Null where the text shows.
   */
  private coveredBy(clientX: number, clientY: number): number[] | null {
    const f = this.file;
    if (!f) return null;
    const p = this.view.toDoc(clientX, clientY), over: number[] = [];
    let offsets: ReadonlyMap<number, number> | undefined;
    const inText = () => (offsets ??= objectOffsets(f.t.runs));
    for (const at of this.objectsAt(clientX, clientY).reverse()) {
      if (!this.floatsOver(at.id, inText)) continue;
      const o = f.t.objects[at.id];
      if (o?.kind !== 'textbox') return over;
      over.push(at.id);
      // (a box with a shadow is drawn on white)
      if (isInkObject(o) || !((o.fill && o.fill !== 'none') || o.look?.shadow)) continue;
      if (!o.geo) return over;
      // (a shape, with a shadow too, only inside its outline: the text shows beside a circle's edge)
      const q = this.flatOf(at.id, at)?.(p) ?? p;
      if (insideOutline(flatten(shapeOutline(o, at.w, at.h).body), { x: q.x - at.x, y: q.y - at.y })) return over;
    }
    return null;
  }

  /** All the figures, pictures and boxes under a point (client coordinates), but for those in a text box (figureInBox): the one drawn last at the end. */
  private objectsAt(clientX: number, clientY: number): PlacedObject[] {
    if (!this.file) return [];
    const p = this.view.toDoc(clientX, clientY);
    const lay = this.file.layout();
    // (ink is clicked on its line, so what is under its box can still be clicked)
    const t = this.file.t, near = 4 / this.view.zoom;
    return lay.objects.filter((o) => {
      if (o.box !== undefined) return false;
      // (nor does a shape a point or two thin have to be hit to the pixel)
      const ink = t.objects[o.id], m = isInkObject(ink) || (ink?.kind === 'textbox' && ink.geo && Math.min(o.w, o.h) < 2 * near) ? near : 0;
      if (!inTurned(o, turnOf(ink)?.rot ?? 0, p, m)) return false;
      if (!isInkObject(ink)) return true;
      const l = inkObjectLine(ink, o);
      return lineNear(l.pts, l.width, p, near);
    });
  }

  /** The figure or picture under a point (client coordinates). */
  private objectAt(clientX: number, clientY: number): number | null {
    if (!this.file) return null;
    const p = this.view.toDoc(clientX, clientY), lay = this.file.layout();
    const hit = this.objectsAt(clientX, clientY);
    // floating ones are on top of the text; one behind the text is picked only away from any text
    const top = hit.filter((o) => o.wrap && o.wrap !== 'behind').pop() ?? hit.find((o) => !o.wrap);
    if (top) return top.id;
    const behind = hit.find((o) => o.wrap === 'behind');
    if (behind && !lay.text.lines.some((l) => p.y >= l.y - (l.above ?? l.ascent) && p.y <= l.y + (l.below ?? l.descent) && p.x >= l.x && p.x <= l.x + l.width)) return behind.id;
    return null;
  }

  /** The structure or picture under a point (client coordinates) in the text box or note being typed into. */
  private figureInBox(clientX: number, clientY: number): number | null {
    const f = this.file;
    if (!f?.box) return null;
    const p = this.view.toDoc(clientX, clientY), id = f.box.id;
    return f.layout().objects.find((o) => o.box === id && inTurned(o, turnOf(f.t.objects[o.id])?.rot ?? 0, p))?.id ?? null;
  }

  /**
   * The figure of the header or footer being typed into under a point (client coordinates): the one on top, and
   * one behind the text (a watermark) only in the header or footer itself, away from its text.
   */
  private figureInHf(e: { clientX: number; clientY: number }): number | null {
    const f = this.file, at = f?.box?.hf;
    const p = this.view.toDoc(e.clientX, e.clientY);
    const h = at ? f.layout().hfs.find((x) => x.page === at.page && x.kind === at.kind) : undefined;
    if (!h) return null;
    const hit = h.objects.filter((o) => inTurned(o, turnOf(f!.t.objects[o.id])?.rot ?? 0, p)).reverse();
    const top = hit.find((o) => o.wrap && o.wrap !== 'behind') ?? hit.find((o) => !o.wrap);
    if (top) return top.id;
    const area = this.view.hfAt(e.clientX, e.clientY);
    if (area?.page !== at!.page || area.kind !== at!.kind || h.whole.lines.some((l) => p.y >= l.y - (l.above ?? l.ascent) && p.y <= l.y + (l.below ?? l.descent) && p.x >= l.x && p.x <= l.x + l.width)) return null;
    return hit[0]?.id ?? null;
  }

  /** Which of a picked structure's corner handles is under a point (only structures have all four). */
  private cornerAt(id: number, o: { x: number; y: number; w: number; h: number }, p: { x: number; y: number }): { left: boolean; top: boolean } | null {
    const obj = this.file?.t.objects[id];
    // (a figure's corner handle sizes its area: it has the one)
    if (obj?.kind !== 'drawing' || obj.frame) return null;
    const hs = 8 / this.view.zoom;
    for (const left of [true, false]) for (const top of [true, false]) {
      if (Math.abs(p.x - (left ? o.x : o.x + o.w)) <= hs && Math.abs(p.y - (top ? o.y : o.y + o.h)) <= hs) return { left, top };
    }
    return null;
  }

  /** Where a point is with a picked figure's turn taken off (its handles are drawn turned with it), or undefined when it isn't turned. */
  private flatOf(id: number, o: { x: number; y: number; w: number; h: number }): ((p: Vec) => Vec) | undefined {
    const rot = turnOf(this.file?.t.objects[id])?.rot;
    if (!rot) return undefined;
    const mid = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
    return (p) => turnAbout(p, mid, -rot);
  }

  /**
   * A turned figure in line with the text, as a handle is pressed (`left` and `top`: which corner): where a point is
   * with its turn taken off, so the corner stays under the mouse as it is sized. The text keeps its top where it is, and its left edge,
   * middle or right edge as its paragraph is aligned, while it turns about its middle. `flat` for one that floats, or
   * whose corner hardly moves as it is sized (one upside down). `free`: its width and height are sized apart.
   */
  private inlineFlat(id: number, o: { x: number; y: number; w: number; h: number }, flat: ((p: Vec) => Vec) | undefined, { left = false, top = false, free = false } = {}): ((p: Vec) => Vec) | undefined {
    const obj = this.file!.t.objects[id], rot = turnOf(obj)?.rot;
    if (!flat || !rot || floatOf(obj)) return flat;
    const align = this.tableAlign(this.file!, id), side = align === 'center' ? 0 : align === 'right' ? -1 : 1;
    // (from the point that stays: the middle is at half the width, or at none, or at half to the left, and half the height)
    const from = { x: o.x + (side === 1 ? 0 : side === 0 ? o.w / 2 : o.w), y: o.y };
    const a = (rot * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    if (free) {
      // half the width and height, from the corner: (side + cos) w - sin h, sin w + (1 + cos) h
      const det = (side + cos) * (1 + cos) + sin * sin;
      if (Math.abs(det) < 0.15) return flat;
      return (p) => {
        const x = p.x - from.x, y = p.y - from.y;
        return { x: o.x + (2 * ((1 + cos) * x + sin * y)) / det, y: o.y + (2 * ((side + cos) * y - sin * x)) / det };
      };
    }
    const w = left ? -o.w / 2 : o.w / 2, h = top ? -o.h / 2 : o.h / 2;
    const v = { x: (side * o.w) / 2 + cos * w - sin * h, y: o.h / 2 + sin * w + cos * h }, long = v.x * v.x + v.y * v.y;
    if (long < 0.04 * (o.w * o.w + o.h * o.h)) return flat;
    return (p) => {
      const k = ((p.x - from.x) * v.x + (p.y - from.y) * v.y) / long;
      return { x: left ? o.x + o.w - k * o.w : o.x + k * o.w, y: top ? o.y + o.h - k * o.h : o.y + k * o.h };
    };
  }

  /** A turned floating figure as its handle is pressed (one lined up in the margins stays so, but from a left corner). */
  private turnedAt(id: number, o: { w: number; h: number }, left: boolean): { turned?: Turned } {
    const obj = this.file!.t.objects[id], fl = floatOf(obj), rot = turnOf(obj)?.rot;
    if (!fl || !rot || (fl.align && !left)) return {};
    return { turned: { float: unaligned(fl, boxWidth(obj, o.w), this.objectPage(id)), rot, w: o.w, h: o.h } };
  }

  /** How a turned figure sized to `w` by `h` from a corner floats, for the corner across from it to stay where it shows (it turns about its middle, which moves). */
  private turnedFloat({ float, rot, w: w0, h: h0 }: Turned, w: number, h: number, left = false, top = false): Float {
    const dw = (w - w0) / 2, dh = (h - h0) / 2;
    const q = turnAbout({ x: left ? -dw : dw, y: top ? -dh : dh }, { x: 0, y: 0 }, rot);
    return { ...float, x: float.x + q.x - dw, y: float.y + (this.upDownFixed([float]) ? 0 : q.y - dh) };
  }

  /** Near the edge of a placed object (where a text box is picked or moved rather than typed into). */
  private nearEdge(id: number, p: { x: number; y: number }): boolean {
    const o = this.file?.layout().objects.find((x) => x.id === id);
    if (!o || this.file?.t.objects[id]?.kind === 'note') return false;
    const m = 5 / this.view.zoom;
    return p.x - o.x < m || o.x + o.w - p.x < m || p.y - o.y < m || o.y + o.h - p.y < m;
  }

  /** (`click`: a column border pressed and let go without moving it: the click it would have been, in the cell.) */
  private pointerDown(e: PointerEvent, click = false): void {
    const f = this.file;
    // (not Control-click on a Mac, that system's right-click: its menu, not a caret or a selection drag)
    if (!f || !dragPress(e)) return;
    // the scroll bars are part of the scrolling area: leave clicks on them alone
    const s = this.view.scroller;
    const r = s.getBoundingClientRect();
    if (e.clientX - r.left >= s.clientWidth || e.clientY - r.top >= s.clientHeight) return;
    e.preventDefault();
    this.closeMenu();
    this.focus();
    const p = this.view.toDoc(e.clientX, e.clientY);
    // a link: Ctrl+click follows it, as in Word (a plain click in Read Mode)
    if (((isMac ? e.metaKey : e.ctrlKey) || this.reading) && !e.shiftKey && !e.altKey) {
      // (not one hidden under a picture, figure or filled box floating over the text)
      const over = this.coveredBy(e.clientX, e.clientY);
      const link = this.linkAtPoint(p, over);
      if (link) { void followLink(link); return; }
      // a compound number or label of the linked SI: open it in the SI
      const si = this.siFieldAt(f, p, over);
      if (si !== null) { this.siUi.follow(si); return; }
    }
    const now0 = performance.now();
    const c0 = this.clicks;
    const n = now0 - c0.time < DOUBLE_CLICK_MS && Math.hypot(e.clientX - c0.at.x, e.clientY - c0.at.y) < 4 ? c0.n + 1 : 1;
    // between pages: a double-click there hides or shows the white space (nothing else happens)
    if (!this.reading && this.view.spaceAt(e.clientX, e.clientY)) { Object.assign(c0, { n, time: now0, at: { x: e.clientX, y: e.clientY } }); return; }
    // typing into a header or footer: clicks in any page's header or footer place the caret there; the document's text can't be changed meanwhile (double-click it to go back)
    if (f.box?.hf && !this.reading) {
      Object.assign(c0, { n, time: now0, at: { x: e.clientX, y: e.clientY } });
      const at = this.view.hfAt(e.clientX, e.clientY);
      if (at && (at.page !== f.box.hf.page || at.kind !== f.box.hf.kind)) this.startHf(at.page, at.kind);
      // a figure in it is picked (also one floating out over the page's text)
      const under = e.shiftKey ? null : this.figureInHf(e), bed = f.box!.ed;
      const from = under !== null ? objectOffsets(bed.t.runs).get(under) : undefined;
      if (from !== undefined) { bed.select(from, from + 1); this.changed('selection'); return; }
      if (!at) return;
      const hit = placeAt(bed.layout(), p.x, p.y), o = hit.offset;
      if (n === 2) bed.selectWord(o);
      else if (n >= 3) bed.selectParagraph(o);
      else bed.setCaret(hit, e.shiftKey);
      this.dragging = { kind: 'box' };
      s.setPointerCapture(e.pointerId);
      return;
    }
    // Outline: a heading's mark picks it with everything under it; a double-click folds or unfolds it
    const mark = this.view.markAt(e.clientX, e.clientY);
    if (mark !== null) {
      Object.assign(c0, { n, time: now0, at: { x: e.clientX, y: e.clientY } });
      this.stopBox();
      if (n === 2) this.outlineFold(mark);
      else this.pickOutline(mark);
      return;
    }
    // Read Mode: text can be picked (to copy) but nothing is moved or typed into
    if (this.reading) {
      Object.assign(c0, { n, time: now0, at: { x: e.clientX, y: e.clientY } });
      const hit = placeAt(f.layout().text, p.x, p.y), o = hit.offset;
      if (n === 2) f.ed.selectWord(o);
      else if (n >= 3) f.ed.selectParagraph(o);
      else f.ed.setCaret(hit, e.shiftKey);
      this.dragging = { kind: 'text' };
      s.setPointerCapture(e.pointerId);
      return;
    }
    // a document protected for filling in forms: a click on a form field fills it in
    if (f.t.protect?.edit === 'forms' && !e.shiftKey) {
      // (one in a table's cell or a text box too, also with another text box or a note open)
      const over = this.objectAt(e.clientX, e.clientY), c = over !== null && this.floatsOver(over) ? null : this.cellAt(p), table = c ? f.t.objects[c.id] : undefined, runs = c && table?.kind === 'table' ? table.table.rows[c.r]?.[c.c]?.runs : undefined;
      // (not in a table that is deleted)
      const deleted = !!c && this.indexes.deletedObjects(f).has(c.id);
      if (c && !deleted && runs?.some((r) => r.obj !== undefined && f.t.objects[r.obj]?.kind === 'form') && this.startCell(c.id, c.r, c.c) && f.box) {
        const ed = f.box.ed, o = offsetAt(ed.layout(), p.x, p.y);
        const obj = this.formAt(f, ed, p, o);
        if (obj !== undefined) { void this.indexes.fill(obj); return; }
      }
      // (a text box is in the text, or in the cell under the point; a footnote's or endnote's text is one too)
      const box = over !== null && (!c || f.t.objects[over]?.kind === 'textbox') ? f.t.objects[over] : undefined, boxed = box?.kind === 'textbox' || box?.kind === 'note';
      const mark = boxed ? (runs ?? f.t.runs).find((r) => r.obj === over) : undefined, hidden = !!this.coveredBy(e.clientX, e.clientY);
      // (nor in a box or a note that is, or whose mark is in what is)
      if (boxed && !deleted && !(box.kind === 'note' && this.indexes.deletedObjects(f).has(over!)) && !(mark && (parseRev(mark.rev)?.kind === 'del' || f.gone?.(mark))) && box.runs.some((r) => r.obj !== undefined && f.t.objects[r.obj]?.kind === 'form') && this.startBox(over!) && f.box) {
        const ed = f.box.ed, obj = this.formAt(f, ed, p, offsetAt(ed.layout(), p.x, p.y));
        if (obj !== undefined) { void this.indexes.fill(obj); return; }
        // (elsewhere in a shape, a click picks it)
        if (box.kind === 'textbox' && box.geo) this.stopBox();
      }
      if (f.box?.cell && !c) this.stopBox();
      else if (f.box && !c && !hidden && over !== f.box.id && this.formAt(f, f.ed, p, offsetAt(f.layout().text, p.x, p.y)) !== undefined) this.stopBox();
    }
    if (f.t.protect?.edit === 'forms' && !f.box && !e.shiftKey && !this.coveredBy(e.clientX, e.clientY)) {
      const o = offsetAt(f.layout().text, p.x, p.y);
      for (const at of [o, o - 1]) {
        const run: TextRun | undefined = at >= 0 ? rt.sliceRuns(f.t.runs, at, at + 1)[0] : undefined, obj = run?.obj;
        if (!run || obj === undefined || f.t.objects[obj]?.kind !== 'form' || parseRev(run.rev)?.kind === 'del' || f.gone?.(run)) continue;
        f.ed.select(at, at + 1);
        void this.indexes.fill(obj);
        return;
      }
    }
    // the figures preview: only its figures' edges and labels take clicks
    if (this.figureOffer.previewing) {
      this.figureOffer.down(p);
      this.dragging = { kind: 'offer' };
      s.setPointerCapture(e.pointerId);
      return;
    }
    // Insert > Figure: a drag draws its area
    if (this.placeNext) {
      const geo = this.placeNext.geo;
      this.placeNext = null;
      this.dragging = { kind: 'figure', ...(geo ? { geo } : {}), from: p, to: p };
      s.setPointerCapture(e.pointerId);
      return;
    }
    // the picked figure's corner handle resizes it (one in a table cell too)
    const picked = this.pickedObject();
    if (picked !== null) {
      const o = f.layout().objects.find((x) => x.id === picked);
      const hs = 8 / this.view.zoom;
      // a structure's other corners resize it too, from the corner across from them
      const flat = o && this.flatOf(picked, o), q = flat ? flat(p) : p;
      const other = o ? this.cornerAt(picked, o, q) : null;
      if (o && other && (other.left || other.top)) {
        const obj = f.t.objects[picked];
        if (obj.kind === 'drawing') {
          // (from a left corner the figure's left edge moves: one lined up in the margins moves from where that put it, no longer lined up)
          const fl = obj.float && other.left ? unaligned(obj.float, boxWidth(obj, o.w), this.objectPage(picked)) : obj.float;
          this.dragging = { kind: 'resize', id: picked, w0: o.w, h0: o.h, ...this.scaleShown(picked, o.w), x0: other.left ? o.x + o.w : o.x, ...other, ...(fl ? { float: fl } : {}), ...(flat ? { flat: this.inlineFlat(picked, o, flat, other), ...this.turnedAt(picked, o, other.left) } : {}) };
          s.setPointerCapture(e.pointerId);
          return;
        }
      }
      // (from inside, no nearer than a third of it, so a small one can be dragged by its middle)
      const corner = (d: number, size: number) => d <= hs && -d <= Math.min(hs, size / 3);
      if (o && corner(q.x - (o.x + o.w), o.w) && corner(q.y - (o.y + o.h), o.h)) {
        const obj = f.t.objects[picked];
        // a shape: wider or narrower, taller or shorter
        if (obj.kind === 'textbox' && obj.geo) {
          this.dragging = { kind: 'shape', id: picked, w0: obj.w, h0: obj.h ?? o.h, from: p };
          s.setPointerCapture(e.pointerId);
          return;
        }
        // a figure's area grows or shrinks (down to what is drawn in it); its structures stay as they are
        if (obj.kind === 'drawing' && obj.frame) {
          const fr = obj.frame, k = o.w / Math.max(1e-6, fr.w);
          const b = emptyContents(obj.contents) ? null : figures.record(obj.contents, f.t.drawingStyle).pic?.box;
          const min = { w: Math.max(18 / k, b ? b.x2 - fr.x : 0), h: Math.max(18 / k, b ? b.y2 - fr.y : 0) };
          const sized = this.inlineFlat(picked, o, flat, { free: true });
          this.dragging = { kind: 'frame', id: picked, frame: fr, k, min, from: sized ? sized(p) : q, ...(sized ? { flat: sized, ...this.turnedAt(picked, o, false) } : {}) };
          s.setPointerCapture(e.pointerId);
          return;
        }
        const scale = obj.kind === 'drawing' || obj.kind === 'picture' ? this.scaleShown(picked, o.w) : { scale0: obj.kind === 'textbox' ? obj.w : 1 };
        this.dragging = { kind: 'resize', id: picked, w0: o.w, h0: o.h, ...scale, x0: o.x, ...(flat ? { flat: this.inlineFlat(picked, o, flat), ...this.turnedAt(picked, o, false) } : {}) };
        s.setPointerCapture(e.pointerId);
        return;
      }
    }
    // in a text box or table cell: clicks inside place its caret (or pick a structure in the cell)
    const inBox = () => {
      Object.assign(c0, { n, time: now0, at: { x: e.clientX, y: e.clientY } });
      const bed = f.box!.ed;
      const under = this.figureInBox(e.clientX, e.clientY) ?? this.objectAt(e.clientX, e.clientY);
      const at = under !== null && under !== f.box!.id ? objectOffsets(bed.t.runs).get(under) : undefined;
      if (at !== undefined) { bed.select(at, at + 1); this.changed('selection'); return; }
      const hit = placeAt(bed.layout(), p.x, p.y), o = hit.offset;
      if (n === 2) bed.selectWord(o);
      else if (n >= 3) bed.selectParagraph(o);
      else bed.setCaret(hit, e.shiftKey);
      this.dragging = { kind: 'box' };
      s.setPointerCapture(e.pointerId);
    };
    // a column's border: dragged, it changes the columns beside it
    const edge = click || e.shiftKey ? null : this.columnEdge(e, p);
    const edged = edge ? f.t.objects[edge.id] : undefined;
    if (edge && edged?.kind === 'table') {
      const last = edge.c + 1 >= edged.table.cols.length, by = last && this.tableAlign(f, edge.id) === 'center' ? 2 : 1;
      const pages = f.layout().pages, page = pages.find((g) => p.y < g.top + g.h) ?? pages[pages.length - 1], placed = f.layout().tables.get(edge.id), indent = placed?.indent ?? 0;
      // (a table of the text can go out into the margin, as far as the page's edge, as in Word; one in a cell, a text box or a column with another before it, or that goes on in one, keeps to that)
      const out = edge.c < 0 && page && objectOffsets(f.t.runs).has(edge.id) && placed?.rows.every((r) => { const g = pages[r.page]; return !!g && Math.abs(r.x - indent - g.x - g.setup.left) < 1; }) ? Math.max(0, edge.x - page.x - indent) : 0;
      const [a, b] = columnReach(edged.table, edge.c, this.tableRoom(f, edge.id), indent, out);
      this.dragging = { kind: 'column', edge, press: e, from: p.x, dx: 0, reach: [a / by, b / by], by, moved: false };
      s.setPointerCapture(e.pointerId);
      return;
    }
    // (a picture floating over the table is clicked, not the cell under it; the Border Painter works on the cell)
    const top = this.tables.painting ? null : this.objectAt(e.clientX, e.clientY);
    const cell = e.shiftKey || (top !== null && this.floatsOver(top)) ? null : this.cellAt(p);
    this.cellRange = null;
    this.cellAnchor = cell;
    // Border Painter: a click on a cell's edge gives it the pen's line
    if (this.tables.painting && cell) {
      const d = { kind: 'paint' as const, drag: new PaintDrag(this.tables.pen) };
      this.paintAt(p, d.drag);
      this.dragging = d;
      s.setPointerCapture(e.pointerId);
      return;
    }
    if (f.box) {
      const id = f.box.id;
      if (f.box.cell && cell?.id === id) {
        if (cell.r !== f.box.cell.r || cell.c !== f.box.cell.c) this.startCell(cell.id, cell.r, cell.c);
        inBox();
        return;
      }
      if (!f.box.cell && this.objectAt(e.clientX, e.clientY) === id && !this.nearEdge(id, p)) { inBox(); return; }
      this.stopBox();
    }
    // a click in a table types into the cell clicked
    if (cell) {
      this.startCell(cell.id, cell.r, cell.c);
      inBox();
      return;
    }
    const ed = f.ed;
    const id = this.objectAt(e.clientX, e.clientY);
    if (id !== null && !e.shiftKey) {
      const obj = f.t.objects[id];
      // a click inside a text box types into it; its edge picks it, to move it or change its look
      if (((obj?.kind === 'textbox' && !obj.geo) || obj?.kind === 'note') && !this.nearEdge(id, p)) { this.startBox(id, p); this.dragging = { kind: 'box' }; s.setPointerCapture(e.pointerId); return; }
      const at = objectOffsets(f.t.runs).get(id);
      if (at !== undefined) {
        ed.select(at, at + 1);
        // a floating figure is moved by dragging it
        const fl = floatOf(obj);
        // (a group moves together; Alt-drag moves one of it on its own, as a Canvas label is)
        // (one lined up in the margins moves from where that put it)
        const free = (x: number, g: Float): Float => unaligned(g, boxWidth(f.t.objects[x], f.layout().sizes.get(x)?.w ?? 0), this.objectPage(x));
        if (fl) {
          const others = e.altKey ? [] : groupOf(f.t, id).filter((x) => x !== id);
          this.dragging = { kind: 'move', id, from: p, float: free(id, fl), moved: false, others: others.map((x) => [x, free(x, floatOf(f.t.objects[x])!)]), boxes: boxesOf(f, [id, ...others]) };
          s.setPointerCapture(e.pointerId);
        }
        // one in line with the text is dragged to another place in the text, as in Word
        else if (obj?.kind !== 'table' && !f.box) { this.dragging = { kind: 'inline', id, from: p, to: null }; s.setPointerCapture(e.pointerId); }
        return;
      }
    }
    const now = performance.now();
    const c = this.clicks;
    c.n = now - c.time < DOUBLE_CLICK_MS && Math.hypot(e.clientX - c.at.x, e.clientY - c.at.y) < 4 ? c.n + 1 : 1;
    c.time = now;
    c.at = { x: e.clientX, y: e.clientY };
    if (c.n === 1) this.beforeClick = { f, anchor: ed.anchor, focus: ed.focus };
    // (the second click of a double-click in a page's top or bottom margin opens its header or footer, which picks no word)
    else if (c.n === 2 && this.view.hfAt(e.clientX, e.clientY)) return;
    const hit = placeAt(f.layout().text, p.x, p.y), o = hit.offset;
    if (c.n === 2) ed.selectWord(o);
    else if (c.n >= 3) ed.selectParagraph(o);
    else ed.setCaret(hit, e.shiftKey);
    this.dragging = { kind: 'text' };
    s.setPointerCapture(e.pointerId);
  }

  private pointerMove(e: PointerEvent): void {
    const f = this.file;
    const d = this.dragging;
    if (!f) return;
    if (!d) {
      const id = this.figureInBox(e.clientX, e.clientY) ?? this.objectAt(e.clientX, e.clientY);
      const p = this.view.toDoc(e.clientX, e.clientY);
      const o = id !== null ? f.t.objects[id] : undefined;
      if (this.figureOffer.previewing) { this.view.scroller.style.cursor = this.figureOffer.hover(p); return; }
      const space = this.reading ? null : this.view.spaceAt(e.clientX, e.clientY);
      if (space) {
        this.view.scroller.style.cursor = space === 'hide' ? HIDE_SPACE_CURSOR : SHOW_SPACE_CURSOR;
        const tip = space === 'hide' ? 'Double-click to hide white space' : 'Double-click to show white space';
        if (this.view.scroller.title !== tip) this.view.scroller.title = tip;
        return;
      }
      // typing into a header or footer: the document's text can't be typed into meanwhile
      if (f.box?.hf) {
        if (this.view.scroller.title) this.view.scroller.title = '';
        this.view.scroller.style.cursor = this.figureInHf(e) !== null ? 'default' : this.view.hfAt(e.clientX, e.clientY) ? IBEAM : 'default';
        return;
      }
      // a figure under the pointer shows its area in light grey
      const hover = o?.kind === 'drawing' && o.frame ? id : null;
      if (this.view.hover !== hover) { this.view.hover = hover; this.view.redraw(); }
      if (this.placeNext) { this.view.scroller.style.cursor = 'crosshair'; return; }
      // the picked figure's corner handle resizes it
      const picked = this.pickedObject();
      const box = picked !== null ? f.layout().objects.find((x) => x.id === picked) : undefined;
      const hs = 8 / this.view.zoom;
      const q = (box && picked !== null && this.flatOf(picked, box)?.(p)) || p;
      const corner = !!box && Math.abs(q.x - (box.x + box.w)) <= hs && Math.abs(q.y - (box.y + box.h)) <= hs;
      const across = box && picked !== null ? this.cornerAt(picked, box, q) : null;
      // (a figure turned about a quarter has its corners' arrows the other way)
      const onSide = picked !== null && Math.abs(Math.sin(((turnOf(f.t.objects[picked])?.rot ?? 0) * Math.PI) / 180)) > Math.SQRT1_2;
      // a structure: a hand, since a double-click opens it for drawing (and a click picks it)
      const over = this.coveredBy(e.clientX, e.clientY);
      const link = id === null || o?.kind === 'table' || o?.kind === 'textbox' || o?.kind === 'note' ? this.linkAtPoint(p, over) : null;
      const siField = !link && (id === null || o?.kind === 'table' || o?.kind === 'textbox' || o?.kind === 'note') ? this.siFieldAt(f, p, over) : null;
      const tip = link ? linkTip(link, !this.reading) : siField !== null ? this.siUi.tip(siField) : '';
      if (this.view.scroller.title !== tip) this.view.scroller.title = tip;
      if ((link || siField !== null) && (this.reading || (isMac ? e.metaKey : e.ctrlKey))) { this.view.scroller.style.cursor = 'pointer'; return; }
      if (this.tables.painting && this.cellAt(p)) { this.view.scroller.style.cursor = 'crosshair'; return; }
      if (this.painter && !this.reading) { this.view.scroller.style.cursor = BRUSH; return; }
      if (!corner && !across && this.columnEdge(e, p)) { this.view.scroller.style.cursor = 'col-resize'; return; }
      this.view.scroller.style.cursor = corner || across ? ((!!across && across.left !== across.top) !== onSide ? 'nesw-resize' : 'nwse-resize')
        // off the page (the grey round it) the plain arrow, as there is no text there to type into;
        // the I-beam is the outlined one, which shows on any page color, shading or picture too
        : id === null ? (this.view.onPage(e.clientX, e.clientY) ? IBEAM : 'default') : o?.kind === 'table' ? IBEAM
        : o?.kind === 'textbox' ? (o.geo || this.nearEdge(id, p) ? 'move' : IBEAM) : o?.kind === 'note' ? IBEAM
        : floatOf(o) ? 'move' : o?.kind === 'drawing' ? 'pointer' : 'default';
      return;
    }
    const at = this.view.toDoc(e.clientX, e.clientY), p = (d.kind === 'resize' || d.kind === 'frame') && d.flat ? d.flat(at) : at;
    if (d.kind === 'offer') { this.figureOffer.move(p); return; }
    if (d.kind === 'figure') { d.to = p; this.view.sketch = rectOf(d.from, d.to); this.view.redraw(); return; }
    if (d.kind === 'shape') {
      const cur = f.t.objects[d.id];
      if (cur?.kind !== 'textbox') return;
      const r = (x: number) => Math.round(x * 100) / 100;
      const w = r(Math.max(6, d.w0 + p.x - d.from.x)), h = r(Math.max(6, d.h0 + p.y - d.from.y));
      // (one step of Undo for the drag: told by the drag itself, as a shape's height left to its text, h unset, is never its laid-out height)
      if (cur.w === w && cur.h === h) return;
      f.ed.update({ ...f.t, objects: { ...f.t.objects, [d.id]: { ...cur, w, h } } } as DocText, d.stepped ? null : 'Resize Shape');
      if (!d.stepped) this.typingAgain();
      d.stepped = true;
      return;
    }
    if (d.kind === 'frame') {
      const w = Math.max(d.min.w, d.frame.w + (p.x - d.from.x) / d.k), h = Math.max(d.min.h, d.frame.h + (p.y - d.from.y) / d.k);
      const cur = f.t.objects[d.id];
      if (cur?.kind !== 'drawing') return;
      const r = (x: number) => Math.round(x * 100) / 100;
      // (one step of Undo for the drag: told by the drag itself, as a move that leaves the size as it
      // was, or one back to the first size, would otherwise start a step again)
      if (cur.frame?.w === r(w) && cur.frame?.h === r(h)) return;
      // (as wide as it shows, which is no wider than its text)
      const room = f.layout().rooms?.get(d.id), at = room ? shownSize({ w: r(w), h: r(h) }, cur.scale ?? 1, room) : { w: w * d.k, h: h * d.k };
      const float = d.turned ? { float: this.turnedFloat(d.turned, at.w, at.h) } : {};
      f.ed.update({ ...f.t, objects: { ...f.t.objects, [d.id]: { ...cur, frame: { ...d.frame, w: r(w), h: r(h) }, ...float } } } as DocText, d.stepped ? null : 'Resize Figure');
      if (!d.stepped) this.typingAgain();
      d.stepped = true;
      return;
    }
    if (d.kind === 'resize') {
      const o = f.t.objects[d.id];
      // (as far as its scale goes and there is room for: past that the size stays, and so does the corner across)
      const scaleOf = (k: number) => Math.min(d.most ?? SCALE_MOST, Math.max(Math.min(0.05, d.scale0), d.scale0 * k));
      const drawn = o?.kind === 'drawing' ? (k: number) => scaleOf(k) / d.scale0 : (k: number) => k;
      const w = d.w0 * drawn(Math.max(12, d.left ? d.x0 - p.x : p.x - d.x0) / d.w0);
      // from a left or top corner: the corner across from it stays put (a floating one moves)
      if ((d.left || d.top) && o?.kind === 'drawing') {
        const k = w / d.w0;
        const next: DocObject = { ...o, scale: Math.abs(d.scale0 * k - 1) < 1e-6 ? undefined : d.scale0 * k };
        if (d.turned) next.float = this.turnedFloat(d.turned, w, d.turned.h * k, d.left, d.top);
        else if (d.float) next.float = { ...d.float, x: d.float.x + (d.left ? d.w0 - w : 0), y: d.float.y + (d.top && !this.upDownFixed([d.float]) ? (d.h0 ?? 0) * (1 - k) : 0) };
        // the first change of the drag makes its undo step; the rest join it
        f.ed.update({ ...f.t, objects: { ...f.t.objects, [d.id]: next } } as DocText, d.recorded ? null : 'Resize');
        if (!d.recorded) this.typingAgain();
        d.recorded = true;
        return;
      }
      if (o?.kind === 'textbox') this.setBoxWidth(d.id, Math.max(18, d.scale0 + (w - d.w0)), !d.recorded);
      else {
        this.setScale(d.id, scaleOf(w / d.w0), !d.recorded);
        const k = scaleOf(w / d.w0) / d.scale0;
        if (d.turned) this.setFloat(d.id, this.turnedFloat(d.turned, d.turned.w * k, d.turned.h * k), null);
      }
      d.recorded = true;
      return;
    }
    if (d.kind === 'move') {
      // (one placed down the page isn't moved up or down where no pages show: see upDownFixed)
      const dx = p.x - d.from.x, dy = this.upDownFixed([d.float, ...d.others.map(([, fl]) => fl)]) ? 0 : p.y - d.from.y;
      if (!d.moved && Math.hypot(dx, dy) * this.view.zoom < 3) return;
      if (d.others.length) {
        const f2 = this.file!;
        const moved = withFloats(f2.t, [[d.id, { x: d.float.x + dx, y: d.float.y + dy }], ...d.others.map(([x, fl]): [number, Partial<Float>] => [x, { x: fl.x + dx, y: fl.y + dy }])]);
        f2.ed.update(moved, d.moved ? null : 'Move');
      } else this.setFloat(d.id, { ...d.float, x: d.float.x + dx, y: d.float.y + dy }, d.moved ? null : 'Move');
      d.moved = true;
      d.to = p;
      const was = this.view.sketch;
      this.view.sketch = this.dropFrame(d);
      if (was || this.view.sketch) this.view.redraw();
      return;
    }
    if (d.kind === 'inline') {
      if (d.to === null && Math.hypot(p.x - d.from.x, p.y - d.from.y) * this.view.zoom < 3) return;
      // the caret shows where it will go
      const hit = placeAt(f.layout().text, p.x, p.y);
      d.to = hit.offset;
      f.ed.setCaret(hit);
      this.view.scroller.style.cursor = 'move';
      return;
    }
    if (d.kind === 'paint') { this.paintAt(p, d.drag); return; }
    if (d.kind === 'column') {
      const dx = p.x - d.from;
      if (!d.moved && Math.abs(dx) * this.view.zoom < 3) return;
      d.moved = true;
      d.dx = Math.max(d.reach[0], Math.min(d.reach[1], dx));
      this.redraw();
      return;
    }
    if (d.kind === 'box') {
      if (this.clicks.n !== 1 || !f.box) return;
      // dragged out of the cell into others of its table: those cells are chosen together
      const a = this.cellAnchor;
      const here = a && f.box.cell ? this.cellAt(p) : null;
      const o = a ? f.t.objects[a.id] : undefined;
      if (a && here && here.id === a.id && (here.r !== a.r || here.c !== a.c) && o?.kind === 'table') {
        const b = blockOf(o.table, a, here);
        const was = this.cellRange;
        this.cellRange = { id: a.id, ...b };
        if (!was || was.r0 !== b.r0 || was.r1 !== b.r1 || was.c0 !== b.c0 || was.c1 !== b.c1) this.cellsShown();
        return;
      }
      if (this.cellRange && here && a && here.r === a.r && here.c === a.c) { this.cellRange = null; this.cellsShown(); }
      f.box.ed.setCaret(placeAt(f.box.ed.layout(), p.x, p.y), true);
      return;
    }
    if (this.clicks.n !== 1) return;
    // dragging past the top or bottom scrolls
    const r = this.view.scroller.getBoundingClientRect();
    if (e.clientY < r.top + 10) this.view.scroller.scrollTop -= 20;
    else if (e.clientY > r.bottom - 10) this.view.scroller.scrollTop += 20;
    f.ed.setCaret(placeAt(f.layout().text, p.x, p.y), true);
  }

  /**
   * Figures dragged in a view without pages, one of them placed from the margin or the page: it
   * shows at its paragraph there, so a drag up or down would move it only on the printed page,
   * unseen. It moves sideways only (a group as a whole).
   */
  private upDownFixed(fls: Float[]): boolean {
    return continuous(this.file!.view.kind) && fls.some((fl) => fl.yFrom === 'margin' || fl.yFrom === 'page');
  }

  /** The border between a table's columns under the pointer, to drag (a finger needn't be as near as the mouse): not while painting, reading, or over a figure in front of the text. */
  private columnEdge(e: PointerEvent, p: { x: number; y: number }): ColumnEdge | null {
    const f = this.file;
    if (!f || this.reading || this.painter || this.tables.painting || f.box?.hf) return null;
    const edge = columnEdgeAt(f.layout(), f.t.objects, p, (e.pointerType === 'touch' ? 10 : 4) / this.view.zoom);
    if (!edge) return null;
    // (the right edge of a table at the right margin stays there: nothing to drag)
    const o = f.t.objects[edge.id];
    if (o?.kind === 'table' && edge.c + 1 >= o.table.cols.length && this.tableAlign(f, edge.id) === 'right') return null;
    // (nor the left edge of one that isn't at the left: its place follows from its width)
    if (edge.c < 0 && /^(right|center)$/.test(this.tableAlign(f, edge.id) ?? '')) return null;
    const over = this.objectAt(e.clientX, e.clientY);
    return over !== null && floatOf(f.t.objects[over]) ? null : edge;
  }

  /** How a table is aligned between the margins, or in the cell or box it is in (centered, both sides move when its right edge is moved). */
  private tableAlign(f: DocFile, id: number): ParaStyle['align'] {
    const within = (runs: TextRun[], paras: ParaStyle[] | undefined, cell?: ParaStyle['align']): ParaStyle['align'] | null => {
      const at = objectOffsets(runs).get(id);
      if (at === undefined) return null;
      const ps = paras?.[paraAt(rt.plainText(runs), at)] ?? {};
      return ps.align ?? cell ?? styleOf(f.t, ps).align;
    };
    const own = within(f.t.runs, f.t.paras);
    if (own !== null) return own;
    // (a table in a cell, text box or note is aligned as its paragraph there; in a cell, as the cell or its column where the paragraph isn't)
    for (const o of Object.values(f.t.objects)) {
      if (o.kind === 'table') {
        for (const [r, row] of o.table.rows.entries()) {
          for (const [c, x] of row.entries()) {
            const there = within(x.runs, x.paras, docCellAlign(o.table, r, c));
            if (there !== null) return there;
          }
        }
      } else if (o.kind === 'textbox' || o.kind === 'note') {
        const there = within(o.runs, o.paras);
        if (there !== null) return there;
      }
    }
    return undefined;
  }

  /** A column's border dragged and let go: the columns beside it changed, in one step of Undo, with typing left where it was. */
  private dropColumn(edge: ColumnEdge, dx: number): void {
    const f = this.file;
    const o = f?.t.objects[edge.id];
    if (!f || o?.kind !== 'table' || edge.c >= o.table.cols.length) return;
    const cols = withEdgeMoved(o.table.cols, edge.c, dx);
    const spot = this.cellSpot(), b = f.box;
    const inBox = b && !b.cell && !b.hf ? { id: b.id, anchor: b.ed.anchor, focus: b.ed.focus } : null;
    if (cols.every((w, i) => w === o.table.cols[i])) { this.redraw(); return; }
    // (the left edge: the table is moved in as much as its first column gets narrower, so the other borders stay)
    const indent = edge.c < 0 ? Math.round(((f.layout().tables.get(edge.id)?.indent ?? 0) + dx) * 100) / 100 : o.table.indent;
    this.setTable(edge.id, { ...o.table, cols, indent: indent || undefined }, 'Column Width');
    if (inBox) { if (this.startBox(inBox.id)) f.box?.ed.select(inBox.anchor, inBox.focus); } else if (spot?.id === edge.id) f.box?.ed.select(spot.start, spot.end); else this.backToCell(spot);
  }

  /** Border Painter: the edge of the cell under a point nearest it gets the pen's line (each edge once a drag; the drag one step of Undo). */
  private paintAt(p: { x: number; y: number }, drag: PaintDrag): void {
    const f = this.file;
    const cell = this.cellAt(p);
    if (!f || !cell) return;
    const o = f.t.objects[cell.id];
    const tb = f.layout().tables.get(cell.id);
    if (o?.kind !== 'table' || !tb) return;
    const t = o.table;
    const at = tb.rows[cell.r];
    if (!at) return;
    const x1 = at.x + tb.xs[cell.c], x2 = at.x + tb.xs[cell.c + spanOf(t, cell.r, cell.c)];
    const y1 = at.y;
    let y2 = at.y;
    for (let r = cell.r; r < cell.r + rowSpanOf(t, cell.r, cell.c); r++) y2 += tb.hs[r] ?? 0;
    const side = nearestSide(p.x, p.y, x1, y1, x2, y2);
    const next = drag.paint(t, cell.r, cell.c, side, cell.id);
    if (next) this.setTable(cell.id, next, drag.count === 1 ? 'Border Painter' : null);
  }

  /** An in-line figure dragged to another place in the text: move it there (one undo step) and keep it picked. */
  private dropInline(id: number, to: number | null): void {
    const f = this.file;
    const at = f ? objectOffsets(f.t.runs).get(id) : undefined;
    if (!f || at === undefined) return;
    const back = () => f.ed.select(objectOffsets(f.t.runs).get(id) ?? at, (objectOffsets(f.t.runs).get(id) ?? at) + 1);
    const plan = inlineMove(at, to);
    if (!plan) { back(); return; }
    if (f.t.track) { this.host.flash('Moving a figure isn\'t tracked: turn off Track Changes to drag it, or cut and paste it.'); back(); return; }
    const run = rt.sliceRuns(f.t.runs, at, at + 1);
    f.ed.replace(plan.insertAt, plan.insertAt, run, undefined, 'Move');
    f.ed.replace(plan.removeAt, plan.removeAt + 1, [], undefined, null);
    back();
  }

  // ---------------------------------------------------------------- figures

  /**
   * Where an object inserted now would go: the text box, note or table cell being typed into, and
   * the place in its text. A command that reads the clipboard or waits for the chemistry engine
   * takes it before the wait and asks again after, so the structure is not left where the cursor
   * has since moved to.
   */
  pasteSpot(): DocSpot {
    const f = this.file;
    if (!f) return { where: '', table: null };
    // (a drawing typed for in a text box or a note goes into the document's own text: insertObject)
    const b = f.box?.cell || f.box?.hf ? f.box : null;
    const where = b ? `${b.id}${b.hf ? `h${b.hf.kind}${b.hf.page}` : ''}${b.cell ? `c${b.cell.r},${b.cell.c}` : ''}` : '';
    const o = b?.cell ? f.t.objects[b.id] : undefined;
    return { where: `${where}|${(b?.ed ?? f.ed).anchor},${(b?.ed ?? f.ed).focus}`, table: o?.kind === 'table' && b?.cell ? { rows: o.table.rows, r: b.cell.r, c: b.cell.c } : null };
  }

  /** Whether an object inserted now would still go where `spot` says (pasteSpot). */
  atPasteSpot(spot: DocSpot | ''): boolean {
    if (!this.file || !spot) return false;
    const now = this.pasteSpot(), was = spot.table;
    if (now.where !== spot.where) return false;
    // (a table's cell is known by its row and column, which are another cell's once a row or column
    // is put in or taken out: every other cell is where it was, too)
    if (!was || !now.table || was.rows === now.table.rows) return true;
    const rows = now.table.rows;
    return rows.length === was.rows.length && rows.every((row, r) => row === was.rows[r] || (row.length === was.rows[r].length && row.every((cell, c) => cell === was.rows[r][c] || (r === was.r && c === was.c))));
  }

  /** Put an object into the text at the caret (in place of the selection), and pick it (kind null: part of the step of Undo before). Its id, which a protected document that turned it away does not have. */
  insertObject(o: DocObject, kind: string | null = 'Insert', look: Partial<rt.RunStyle> = {}): number {
    const f = this.file!;
    // (a field, number, reference or citation goes into the text box or note typed into too, or, where
    // that can't hold it, is typed on with in the document's text, not half in one and half in the other)
    const inBox = this.boxKind(f);
    const texty = o.kind === 'si' || o.kind === 'field' || o.kind === 'ref' || o.kind === 'seq' || o.kind === 'cite';
    if (texty && inBox && inBox !== 'hf' && !BOX_TAKES[inBox](o.kind)) this.stopBox('beside');
    const b = f.box?.cell || f.box?.hf || (texty && f.box) ? f.box : null;
    if (b && (o.kind === 'table' || o.kind === 'textbox' || o.kind === 'bib' || o.kind === 'toc' || o.kind === 'tof' || o.kind === 'index' || o.kind === 'toa' || (b.hf && (o.kind === 'note' || o.kind === 'cite' || o.kind === 'math')))) this.stopBox('beside');
    else if (b) {
      // into the table cell typed into: the object joins the document, its character the cell's text
      const id = nextObjectId(f.t);
      const bed = b.ed;
      const at = bed.start;
      if (!this.pasteWith({ ...f.t, objects: { ...f.t.objects, [id]: o } } as DocText, () => {
        f.joinBox(() => bed.replace(bed.start, bed.end, [objectRun(id, { ...bed.typingStyle(), ...look })], undefined, 'edit'));
      }, kind)) return id;
      if (!b.hf) b.recorded = false;
      if (o.kind === 'drawing' || o.kind === 'picture') bed.select(at, at + 1);
      if (b.cell) this.cellAgain(); else this.typingAgain(f);
      return id;
    }
    const ed = f.ed;
    const id = nextObjectId(f.t);
    const style = { ...ed.typingStyle(), ...look };
    const at = ed.start;
    if (!this.pasteWith({ ...f.t, objects: { ...f.t.objects, [id]: o } } as DocText, () => ed.replace(ed.start, ed.end, [objectRun(id, style)], undefined, null), kind)) return id;
    // a figure alone in its paragraph is centred, as journals set them
    if (o.kind === 'drawing' || o.kind === 'picture') {
      const text = ed.text;
      const p = paraAt(text, at);
      const r = paraRange(text, p);
      // (part of the insert's undo step, so one Undo takes the figure out)
      if (r.end - r.start === 1) ed.setParas(p, p, { align: 'center', firstLine: undefined }, null);
      ed.select(at, at + 1);
    }
    return id;
  }

  /**
   * After a change to the document made while typing in a table cell (a figure, field or
   * cross-reference put in, a paste with figures): the cell's typing starts again from there, with
   * the caret or selection where it was. The change is then one step of Undo, the document's,
   * rather than a step of the cell's typing plus a step of the document's (F3 Needs Owner 8).
   */
  private cellAgain(): void {
    const f = this.file;
    const b = f?.box;
    if (!f || !b?.cell) return;
    const { id, cell } = b;
    const { start, end, text } = b.ed;
    f.endBox();
    if (!this.startCell(id, cell.r, cell.c)) return;
    f.box?.ed.select(sameOffset(text, f.box.ed.text, start), sameOffset(text, f.box.ed.text, end));
  }

  /**
   * After a change to the document made while a table cell, text box, note or header is typed into
   * (its picture's look, a figure's size, a page setting): the typing there starts again from here,
   * the caret or selection where it was, so the next Undo takes back the change, not the typing before it.
   */
  typingAgain(of: DocFile | null = this.file): void {
    // (a document not shown has nothing typed into: leaving its tab ended that)
    if (of !== this.file) return;
    const f = this.file;
    const b = f?.box;
    // (a protected document turned the change away: the typing goes on as it was, with its Redo)
    if (!f || !b || f.ed.turnedAway) return;
    if (!b.hf) { if (b.cell) this.cellAgain(); else this.boxAgain(); return; }
    const { page, kind } = b.hf;
    const { start, end, text } = b.ed;
    // (only opened, nothing typed and nothing changed since: still just an opening for Undo to take back)
    const again = b.again || b.ed.t !== b.start || f.ed.lastStep !== b.step;
    this.stayPut(() => {
      f.endBox();
      const ed = f.editHf(page, kind);
      if (!ed) { this.changed('selection'); return; }
      if (f.box) f.box.again = again;
      ed.onTyped = (typed) => afterTyping(ed, typed);
      ed.select(sameOffset(text, ed.text, start), sameOffset(text, ed.text, end));
      this.changed('selection');
    });
  }

  /** insertDrawing, once the drawing's compound labels are looked at (split view's Insert, the Compound Library). */
  async insertChecked(contents: Contents): Promise<void> {
    if (await this.labelsFree([contents], 'inserted')) this.insertDrawing(contents);
  }

  /** Split view's Insert: a drawing as a figure at the caret, with the caret after it so typing carries on. */
  insertDrawing(contents: Contents): void {
    if (!this.file) return;
    this.insertObject({ kind: 'drawing', contents }, 'Insert Structure');
    // (in a table cell or header being typed in, its caret, as insertObject put the figure there;
    // a text box's or note's figure goes in the body: the body's caret)
    const f = this.file;
    const ed = f.box && (f.box.cell || f.box.hf) ? f.box.ed : f.ed;
    ed.setCaret(ed.end, false);
    this.focus();
  }

  /** The window got narrower or wider (split view): fit the page width if the page no longer fits. */
  refit(): void {
    const f = this.file;
    if (!f) return;
    this.view.resize();
    const room = this.view.scroller.clientWidth - 48, page = f.layout().pageW;
    if (room < page * this.view.zoom) this.view.fitWidth();
    else if (this.view.zoom < ACTUAL) { if (room >= page * ACTUAL) this.view.setZoom(ACTUAL); else this.view.fitWidth(); }
    else this.redraw();
  }

  /** Open a figure in the drawing tools; the document gets the changed drawing on Done. */
  /** A drawing tool picked from a toolbox: the picked structure opens for it, else a new one starts at the cursor. */
  drawWithTool(): void {
    if (!this.file) return;
    const id = this.pickedObject();
    if (id !== null && this.file.t.objects[id]?.kind === 'drawing') this.editFigure(id);
    else this.drawNew();
  }

  editFigure(id: number, tools = false): void {
    const f = this.file;
    const o = f?.t.objects[id];
    if (o?.kind === 'picture' && o.chart) { this.editChart(id); return; }
    if (o?.kind === 'picture' && o.embed) { void this.openEmbedded(id); return; }
    if (!f || !o || o.kind !== 'drawing') return;
    // a diagram opens its text and look (Edit Drawing still opens the drawing tools on it)
    if (!tools && this.host.editDiagram && o.contents.shapes.some((s) => s.diagram)) {
      void this.host.editDiagram(o.contents).then((c) => {
        const cur = this.file === f ? f.t.objects[id] : undefined;
        if (!c || cur?.kind !== 'drawing') return;
        this.putObject(id, { ...cur, contents: c }, 'Edit Diagram');
        this.focus();
      });
      return;
    }
    const spot = this.cellSpot();
    let grown: FigureFrame | null = null;
    const done = (c: Contents | null) => {
      this.inPlace = null;
      this.comments.update();
      if (this.file === f) this.backToCell(spot);
      if (!c || this.file !== f) { this.focus(); return; }
      const cur = f.t.objects[id];
      if (cur?.kind !== 'drawing') return;
      // drawn in a figure matching its picture: the picture's look kept on what was drawn
      const fp = cur.fromPicture;
      const next: DocObject = { ...cur, contents: fp?.style === 'match' && fp.look ? withLook(c, fp.look, f.t.drawingStyle) : c };
      // a figure grown to hold its structures: it grows round them, so on the page they stay where they were drawn
      if (grown && cur.frame) {
        const at = f.layout().objects.find((x) => x.id === id);
        const k = at ? at.w / Math.max(1e-6, cur.frame.w) : pictureScale(cur.scale);
        next.frame = grown;
        if (cur.float) next.float = { ...cur.float, x: cur.float.x - (cur.frame.x - grown.x) * k, y: cur.float.y - (cur.frame.y - grown.y) * k };
      }
      this.putObject(id, next, grown ? 'Edit Figure (Grown to Fit)' : 'Edit Figure');
      this.focus();
    };
    const place = this.placeFor(id, (box) => { grown = box; });
    if (place && this.host.editInPlace) { this.host.editInPlace(o.contents, place, done); this.comments.update(); return; }
    this.host.editDrawing(o.contents, 'Figure', done);
  }

  /** A structure being drawn in place on its page, and the pane it is in. */
  private inPlace: { v: DocView; place: InPlace; id: number } | null = null;

  /**
   * Drawing a figure's structures in place on its page: how the drawing tools line up with it
   * (null when they can't: turned, in a header or footer, or a view without pages). `grow`
   * gets the figure's new area when its structures outgrew it and Grow Figure was chosen.
   */
  private placeFor(id: number, grow: (frame: FigureFrame) => void, fresh = false): InPlace | null {
    const f = this.file;
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'drawing' || !this.host.editInPlace || this.reading || turnOf(o)) return null;
    const v = this.view;
    if (v.kind !== 'print' && v.kind !== 'web') return null;
    const find = () => f.layout().objects.find((x) => x.id === id) ?? null;
    const at0 = find();
    if (!at0 || at0.w <= 0) return null;
    // (a new structure's room is only room to draw in: not a figure, with no edges or Grow Figure)
    const room = fresh ? o.frame : undefined;
    const fr = fresh ? undefined : o.frame;
    const style = f.t.drawingStyle;
    const edge = fr ?? room;
    const box = edge ? { x1: edge.x, y1: edge.y, x2: edge.x + edge.w, y2: edge.y + edge.h } : figures.record(o.contents, style).pic?.box;
    if (!box) return null;
    // drawing points to the page's
    const s = at0.w / Math.max(1e-6, box.x2 - box.x1);
    // the figure's area grown round structures that reach past it (null when they fit); grown
    // round their picture (with its margin), though what is drawn up to the edges still fits
    const outgrown = (c: Contents): FigureFrame | null => {
      if (!fr || emptyContents(c)) return null;
      const rec = figures.record(c, style);
      return outgrownFrame(fr, rec.doc.bounds(), rec.pic?.box ?? null);
    };
    const place: InPlace = {
      title: fr ? 'Figure' : fresh ? 'New Structure' : 'Structure',
      style: o.fromPicture ? drawingStyleOf(o.fromPicture, style) : undefined,
      rect: () => {
        const el = v.scroller;
        if (!el.isConnected) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left + el.clientLeft, top: r.top + el.clientTop, width: el.clientWidth, height: el.clientHeight };
      },
      view: () => {
        const at = find();
        if (!at) return null;
        const p = v.toScreen(at.x, at.y);
        const k = s * v.zoom;
        return { scale: k, ox: p.x - box.x1 * k, oy: p.y - box.y1 * k };
      },
      follow: (want) => {
        const z = want.scale / s;
        if (Math.abs(z - v.zoom) > 1e-6 * z) v.setZoom(z);
        const now = place.view();
        if (!now) return;
        v.scroller.scrollLeft += now.ox - want.ox;
        v.scroller.scrollTop += now.oy - want.oy;
      },
      moved: () => {},
      show: (paint) => {
        v.live = paint ? {
          id,
          fade: true,
          paint: (ctx, at) => {
            ctx.save();
            ctx.translate(at.x - box.x1 * s, at.y - box.y1 * s);
            ctx.scale(s, s);
            // a figure's edges, while its structures are drawn (they may reach past them: nothing is cut off)
            // (and a new structure's room, to show where it goes)
            if (edge) {
              const px = 1 / (s * v.zoom);
              ctx.strokeStyle = FIGURE_EDGE;
              ctx.lineWidth = px;
              ctx.setLineDash([5 * px, 4 * px]);
              ctx.strokeRect(edge.x, edge.y, edge.w, edge.h);
              ctx.setLineDash([]);
            }
            // tracing: the picture faintly where it was, under what is drawn
            this.paintTrace(ctx, id, s * v.zoom, this.redrawOf(v));
            paint(ctx);
            ctx.restore();
          },
        } : null;
        v.redraw();
      },
      area: (drawn) => {
        if (fr) return { x1: fr.x - 12, y1: fr.y - 12, x2: fr.x + fr.w + 12, y2: fr.y + fr.h + 12 };
        const m = PLACE_MARGIN;
        const r = drawn ? { x1: Math.min(box.x1, drawn.x1), y1: Math.min(box.y1, drawn.y1), x2: Math.max(box.x2, drawn.x2), y2: Math.max(box.y2, drawn.y2) } : box;
        return { x1: r.x1 - m, y1: r.y1 - m, x2: r.x2 + m, y2: r.y2 + m };
      },
      beforeDone: fr ? async (c) => {
        // structures reaching past the figure: grow it round them, or go back and draw on
        const need = outgrown(c);
        if (!need) return true;
        const ok = await ask('Grow the Figure?', [], {
          ok: 'Grow Figure',
          note: 'The structure reaches past the edges of its figure. Grow the figure to fit it (the text around it moves to make room), or Cancel to go back to the drawing. Nothing is cut off.',
        });
        if (!ok) return false;
        grow(need);
        return true;
      } : undefined,
      // saving, switching tabs or closing mid-drawing: grown without asking (there's no going back to the drawing then)
      fitNow: fr ? (c) => {
        const need = outgrown(c);
        if (need) grow(need);
      } : undefined,
    };
    this.inPlace = { v, place, id };
    return place;
  }

  /** Insert > Chart: a chart with its own data (sample data to type over) at the caret, with the chart pane open on it. */
  private insertChart(): void {
    const f = this.file!;
    const room = f.layout().textW;
    const w = Math.min(360, room), h = w * 0.6;
    const box = newChartBox('column', w, h);
    const size = chartPoints(box.chart);
    const id = this.insertObject({ kind: 'picture', src: chartBoxPng(box, size.w, size.h), w: size.w, h: size.h, px: { w: box.chart.w, h: box.chart.h }, chart: box }, 'Insert Chart');
    this.editChart(id);
  }

  /**
   * Take a figure out of the place that holds it, as the page's own Delete does: from the text, or
   * from the text box, note or table cell it is in (typed into first, as a click there does), as a
   * step of Undo of its own. False when it is somewhere this does not reach (a header or footer
   * that is not open).
   */
  private deleteFigure(f: DocFile, id: number, label: string): boolean {
    const del = (box: NonNullable<DocFile['box']>, at: number): void => {
      // (its own step, and typing in the box afterwards starts another)
      if (!box.hf) box.recorded = false;
      box.ed.select(at, at + 1);
      box.ed.replaceSelection([], undefined, label);
      if (!box.hf) box.recorded = false;
    };
    const there = (ed: DocFile['ed']): number | undefined => objectOffsets(ed.t.runs).get(id);
    // (true only when it is gone: a document that refuses changes keeps it; with changes tracked
    // its character stays, marked deleted, and that is gone too)
    const gone = (ed: DocFile['ed']): boolean => !ed.t.runs.some((r) => r.obj === id && parseRev(r.rev)?.kind !== 'del');
    // in the box being typed in (a table cell, a text box, a note or a header)
    if (f.box) {
      const b = f.box;
      const at = there(b.ed);
      if (at !== undefined) { del(b, at); return gone(b.ed); }
    }
    // in the text
    const at = there(f.ed);
    if (at !== undefined) {
      this.stopBox();
      f.ed.select(at, at + 1);
      f.ed.replaceSelection([], undefined, label);
      return gone(f.ed);
    }
    // in a table cell, a text box or a note: typed into, then taken out of its text
    const cell = cellHolding(f.t, id);
    const holder = cell ? null : boxHolding(f.t, id);
    if (cell) { if (!this.startCell(cell.id, cell.r, cell.c)) return false; }
    else if (holder !== null) { this.stopBox(); if (!this.startBox(holder)) return false; }
    else return false;
    const box = f.box;
    const inside = box ? there(box.ed) : undefined;
    // (a box opened for it that doesn't hold it after all is closed again)
    if (!box || inside === undefined) { if (box) this.stopBox(); return false; }
    del(box, inside);
    return gone(box.ed);
  }

  /** A chart's data and settings (double-click it), in the chart pane beside the page; it keeps the size it is shown at. */
  private editChart(id: number): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'picture' || !o.chart) return;
    // (the file keeps an object after its character is taken out of the text, until it is saved:
    // a chart that is no longer in the text, in a table cell or in a header counts as gone)
    const obj = () => {
      if (this.file !== f) return null;
      const cur = f.t.objects[id];
      return cur?.kind === 'picture' && cur.chart && usedObjects(f.t).has(id) ? cur : null;
    };
    openChartPane({
      current: () => {
        const cur = obj();
        if (!cur?.chart) return null;
        const k = pictureScale(cur.scale);
        return sizedBox(cur.chart, cur.w * k, cur.h * k);
      },
      commit: (b, final, pictureOnly) => {
        const cur = obj();
        if (!cur) return;
        const k = pictureScale(cur.scale);
        const got = sizedBox(b, cur.w * k, cur.h * k);
        const size = chartPoints(got.chart);
        // (the page draws the chart from its data; the picture is for other programs: a quick one while typing)
        const next: DocObject = { ...cur, chart: got, src: chartBoxPng(got, size.w, size.h, final ? 3 : 1), w: size.w, h: size.h, px: { w: got.chart.w, h: got.chart.h }, scale: undefined };
        // (only the picture made again at full quality: part of the last step, not one of its own)
        this.putObject(id, next, pictureOnly ? null : 'Edit Chart');
      },
      remove: () => {
        if (!obj()) return;
        // (a protected document says itself that it refused: that is what stays said)
        f.ed.turnedAway = f.textEd.turnedAway = false;
        if (!this.deleteFigure(f, id, 'Delete chart') && !f.ed.turnedAway && !f.textEd.turnedAway) this.host.flash('Click the chart and press Delete to remove it.');
        this.focus();
      },
      undo: () => { if (this.file === f) this.undo(false); },
      redo: () => { if (this.file === f) this.undo(true); },
      // (closed with × or Esc: the keys go back to the page; not when the tab is being put away)
      closed: (byUser) => { if (byUser && this.file === f) this.focus(); },
    }, (m, ms) => this.host.flash(m, ms));
  }

  /**
   * Picture Format…: a picture's corrections, colours, see-through, Remove Background and crop
   * (to a shape or proportions). Cropping to proportions keeps its width and changes its height.
   */
  async formatPicture(id: number): Promise<void> {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'picture' || o.chart) return;
    const spot = this.cellSpot();
    const got = await pictureFormat({ src: o.src, fx: o.fx, crop: o.crop, w: o.w, h: o.h });
    if (this.file !== f) return;
    this.backToCell(spot);
    const cur = f.t.objects[id];
    if (!got || cur?.kind !== 'picture') { this.focus(); return; }
    const next: DocObject = { ...cur, fx: got.fx };
    if (!got.fx) delete next.fx;
    if (got.crop) {
      const c = got.crop;
      if (c.l || c.t || c.r || c.b) next.crop = c; else delete next.crop;
    }
    // (proportions chosen change its height even when the crop stays as it was)
    if (got.aspect) next.h = Math.round((cur.w / got.aspect) * 100) / 100;
    this.putObject(id, next, 'Picture Format');
    this.focus();
  }

  /** The scale a figure or picture is shown at, `w` wide (less than its own where that is too wide for the page), and the scale that fills the width there. */
  private scaleShown(id: number, w: number): { scale0: number; most?: number } {
    const f = this.file!, o = f.t.objects[id];
    if (o?.kind !== 'drawing' && o?.kind !== 'picture') return { scale0: 1 };
    const own = o.kind === 'drawing' ? drawingOwnSize(o, () => figures.size(o.contents, f.t.drawingStyle)).w : o.w;
    const scale0 = pictureScale(o.scale), room = f.layout().rooms?.get(id);
    if (!(own > 0) || !(w > 0)) return { scale0 };
    const shown = own * scale0 > w + 0.01 ? w / own : scale0;
    return { scale0: shown, ...(room ? { most: Math.min(SCALE_MOST, Math.max(shown, room / own)) } : {}) };
  }

  /** Make a figure or picture bigger or smaller (1 is its own size). */
  setScale(id: number, scale: number, record = true): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (!o || (o.kind !== 'drawing' && o.kind !== 'picture')) return;
    const next: DocObject = { ...o, scale: Math.abs(scale - 1) < 1e-6 ? undefined : pictureScale(scale) };
    this.putObject(id, next, record ? 'Resize' : null);
  }

  /** Change a figure's or picture's frame and shadow (undefined values take them off). */
  setLook(id: number, patch: Partial<FigureLook>): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (!o || (o.kind !== 'drawing' && o.kind !== 'picture' && o.kind !== 'textbox') || isInkObject(o)) return;
    const look: FigureLook = { ...o.look, ...patch };
    for (const k of Object.keys(look) as (keyof FigureLook)[]) if (look[k] === undefined) delete look[k];
    const next: DocObject = { ...o, look: Object.keys(look).length ? look : undefined };
    this.putObject(id, next, 'Picture Format');
  }

  /** The frame and shadow of the figure picked. */
  lookOf(id: number): FigureLook | undefined {
    return lookOf(this.file?.t.objects[id]);
  }

  /** A text box's width (it grows down to fit its text). */
  setBoxWidth(id: number, w: number, record = true): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'textbox') return;
    this.putObject(id, { ...o, w }, record ? 'Resize' : null);
  }

  /** Change a figure's or text box's background colour (text boxes only). */
  setFill(id: number, fill: string | undefined): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'textbox') return;
    this.putObject(id, { ...o, fill }, 'Fill');
  }

  /** Put a figure on the page at a place (or back in its line with null). Text boxes always float. */
  setFloat(id: number, fl: Float | null, kind: string | null = 'Wrap Text'): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (!o || (o.kind !== 'drawing' && o.kind !== 'picture' && o.kind !== 'textbox')) return;
    if (!fl && o.kind === 'textbox') return;
    const why = fl && staysInLine(f.t, id);
    if (why) { this.host.flash(why); return; }
    // already so (Wrap Text's choice it has): no step of Undo
    const cur = floatOf(o);
    if (JSON.stringify(cur ?? null) === JSON.stringify(fl)) return;
    // (placed across by hand: no longer lined up in the margins)
    if (fl?.align && cur && (fl.x !== cur.x || fl.xFrom !== cur.xFrom)) fl = { ...fl, align: undefined };
    // (into or out of its line: its name and hidden mark in the Selection Pane go with it)
    const next = fl && cur ? { ...o, float: fl } as DocObject : withFloat(o, fl ?? undefined);
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: next } } as DocText, kind);
    if (!cur && floatOf(next)?.hidden) this.host.flash('This figure is hidden in Word. Show it in the Selection Pane.');
    if (kind !== null) this.typingAgain();
  }

  /**
   * Where a page's left margin is in the layout's coordinates: a floating figure's x is measured
   * from there (its page's own setup, and the middle-of-the-widest-page shift of a narrower one),
   * not from the document's first page setup.
   */
  private pageLeft(lay: DocLayout, page: number): number {
    const pg = lay.pages[page];
    return pg ? pg.x + pg.setup.left : this.file!.t.page.left;
  }

  /**
   * Wrap Text: in line with the text, or floating with text round it (square, top and bottom),
   * or behind or in front of the text. A figure taken out of its line stays where it was shown.
   */
  setWrap(id: number, wrap: WrapKind | 'inline'): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (!o) return;
    const cur = floatOf(o);
    if (wrap === 'inline') {
      // (a group goes into the text together, as Word's does)
      if (cur && o.kind !== 'textbox') f.ed.update(inLine(f.t, id), 'Wrap Text');
      return;
    }
    // (a group's figures together, as in Word)
    const group = cur ? groupOf(f.t, id) : [];
    if (group.length > 1) {
      if (group.every((x) => floatOf(f.t.objects[x])?.wrap === wrap)) return;
      if (f.ed.update(withFloats(f.t, group.map((x) => [x, { wrap }])), 'Wrap Text')) this.typingAgain();
      return;
    }
    if (cur) { this.setFloat(id, { ...cur, wrap }); return; }
    // from its line: keep it where it is, measured from the top of its paragraph and the left margin
    const lay = f.layout();
    const placed = lay.objects.find((x) => x.id === id);
    const at = objectOffsets(f.t.runs).get(id);
    const para = at !== undefined ? paraAt(f.ed.text, at) : 0;
    const [el, et] = lookExtentOf(o);
    const top = lay.paraTops[para];
    const x = placed ? placed.x - el - this.pageLeft(lay, placed.page) : 0;
    const y = placed && top ? placed.y - et - top.y : 0;
    this.setFloat(id, { wrap, x, y });
    // (in a line on a later page than its paragraph starts on: to a paragraph that starts there, as a figure is on its paragraph's page)
    if (placed && top && placed.page !== top.page && floatOf(f.t.objects[id])) this.floatOnPage(placed.page, [{ id, x: placed.x - el, y: placed.y - et }]);
  }

  /** The paragraph starting on a page that is beside a height (the last one above it, else the page's first), past paragraph `after` and before `until`; -1 for none. */
  private paraOnPage(lay: DocLayout, page: number, y: number, after = -1, until = Infinity): number {
    let to = -1;
    lay.paraTops.forEach((pt, i) => { if (i > after && i < until && pt.page === page && (to < 0 || (pt.y <= y + 0.5 && pt.y > lay.paraTops[to].y))) to = i; });
    return to;
  }

  /** The paragraph a figure drawn at a point belongs to: the one beside it, or, when that starts on another page, one starting on the point's page. */
  private paraBeside(lay: DocLayout, x: number, y: number): number {
    const para = paraAt(this.file!.ed.text, offsetAt(lay.text, x, y));
    const page = pageAtY(lay, y);
    if (!lay.paraTops[para] || lay.paraTops[para].page === page) return para;
    const to = this.paraOnPage(lay, page, y);
    if (to < 0) this.noParaOn(page);
    return to < 0 ? para : to;
  }

  /** Say that a figure can't be on a page, and which page it is on with its own paragraph (the next one, where the figure pushed that paragraph over). */
  private noParaOn(page: number, id?: number): void {
    const on = this.file?.layout().objects.find((o) => o.id === id)?.page;
    this.host.flash(`No paragraph that starts on page ${page + 1} can hold the figure, so it is on ${on === undefined || on === page ? "its own paragraph's page" : `page ${on + 1}, with its own paragraph`}.`, 6000);
  }

  /** While a figure (and its group) is dragged over another page than it is on, which it goes to only when let go: where it will be, to outline there. Null on its own page. */
  private dropFrame(d: { id: number; boxes?: FloatBoxAt[]; from: Vec; to?: Vec; float: Float; others: [number, Float][] }): Rect | null {
    const f = this.file;
    const boxes = d.boxes?.filter((b) => !b.unseen);
    if (!f || !d.to || !boxes?.length || this.upDownFixed([d.float, ...d.others.map(([, fl]) => fl)])) return null;
    const lay = f.layout(), now = lay.objects.find((x) => x.id === d.id);
    if (!now || now.page === pageAtY(lay, d.to.y)) return null;
    const dx = d.to.x - d.from.x, dy = d.to.y - d.from.y;
    const page = pageAtY(lay, d.to.y);
    // (no paragraph there to hold it: it goes back to its own page)
    if (this.paraOnPage(lay, page, d.to.y) < 0) return null;
    const { all, dx: x, dy: y } = this.onPageAt(lay, page, boxes.map((b) => boxOnPage(lay, b, pageOfBox(lay, boxes[0]))).map((b) => ({ ...b, x: b.x + dx, y: b.y + dy })));
    // (a turned one: the box round it as it shows, about the same middle)
    const seen = all.map((r) => {
      const { w, h } = turnedSize(r.w, r.h, turnOf(f.t.objects[r.id])?.rot ?? 0);
      return { x1: r.x + (r.w - w) / 2, y1: r.y + (r.h - h) / 2, x2: r.x + (r.w + w) / 2, y2: r.y + (r.h + h) / 2 };
    });
    return { x1: minOf(seen.map((r) => r.x1)) + x, y1: minOf(seen.map((r) => r.y1)) + y, x2: maxOf(seen.map((r) => r.x2)) + x, y2: maxOf(seen.map((r) => r.y2)) + y };
  }

  /** Figures' boxes with their sizes, and how far they move, all together, to be kept on a page (text goes round figures only above the bottom margin). */
  private onPageAt(lay: DocLayout, page: number, boxes: FloatBoxAt[]): { all: (FloatBoxAt & { w: number; h: number; beside: boolean })[]; dx: number; dy: number } {
    const f = this.file!, pg = lay.pages[page];
    const all = boxes.flatMap((b) => {
      const o = f.t.objects[b.id], fl = floatOf(o), size = lay.sizes.get(b.id);
      if (!fl || !size) return [];
      const [, t, , u] = lookExtentOf(o);
      return [{ ...b, w: boxWidth(o, size.w), h: size.h + t + u, beside: (!fl.yFrom || fl.yFrom === 'para') && (fl.wrap === 'square' || fl.wrap === 'topBottom') }];
    });
    const seen = all.filter((b) => !b.unseen);
    const x1 = minOf(seen.map((b) => b.x)), y1 = minOf(seen.map((b) => b.y));
    const x2 = maxOf(seen.map((b) => b.x + b.w)), y2 = maxOf(seen.map((b) => b.y + b.h));
    const foot = pg.top + pg.setup.h - (seen.some((b) => b.beside) ? pg.setup.bottom : 0);
    return { all, dx: Math.max(pg.x - x1, Math.min(0, pg.x + pg.setup.w - x2)), dy: Math.max(pg.top - y1, Math.min(0, foot - y2)) };
  }

  /** Where a dragged group's boxes are let go, all of them on the page of the figure dragged; undefined when they weren't noted. */
  private draggedBoxes(d: { boxes?: FloatBoxAt[]; from: Vec; to?: Vec; float: Float; others: [number, Float][] }): FloatBoxAt[] | undefined {
    const f = this.file, { boxes, from, to } = d;
    if (!f || !boxes?.length || !to) return undefined;
    const lay = f.layout(), dy = this.upDownFixed([d.float, ...d.others.map(([, fl]) => fl)]) ? 0 : to.y - from.y;
    return boxes.map((b) => boxOnPage(lay, b, pageOfBox(lay, boxes[0]))).map((b) => ({ ...b, x: b.x + to.x - from.x, y: b.y + dy }));
  }

  /** A dragged figure (and its group) let go over another page than it is on: put there. False when it is on that page already, or can't go there. */
  private dropOnPage(id: number, boxes: FloatBoxAt[] | undefined, from: { x: number; y: number }, to: { x: number; y: number } | undefined): boolean {
    const f = this.file;
    if (!f || !to || boxes?.[0]?.id !== id) return false;
    const lay = f.layout();
    const page = pageAtY(lay, to.y);
    const now = lay.objects.find((x) => x.id === id);
    if (!now || now.page === page) return false;
    return this.floatOnPage(page, boxes.map((b) => boxOnPage(lay, b, pageOfBox(lay, boxes[0]))).map((b) => ({ ...b, x: b.x + to.x - from.x, y: b.y + to.y - from.y })));
  }

  /**
   * Put floating figures (the first one picked, the rest its group) on a page, with their boxes
   * where given, or as near as the page holds them: they go to a paragraph that starts on that
   * page, in the step of Undo before. False, with nothing changed, when no paragraph can hold them there.
   */
  private floatOnPage(page: number, boxes: FloatBoxAt[], /** Say nothing when it can't. */ quiet = false): boolean {
    const f = this.file!;
    const was = f.t, sel = [f.ed.start, f.ed.end] as const;
    const lay0 = f.layout();
    const pg = lay0.pages[page];
    if (!pg || !boxes.some((b) => f.t.objects[b.id])) return false;
    // the whole group is kept on the page (text goes round figures only above the bottom margin)
    const fromPara = (fl: Float) => !fl.yFrom || fl.yFrom === 'para';
    const { all, dx, dy } = this.onPageAt(lay0, page, boxes);
    let after = -1, until = Infinity;
    // (moving a figure lets the text it was in the way of move up, which can take the paragraph
    // chosen to the page before, or shift it: looked at again until the figure is where it was put)
    for (let k = 0; k < 8; k++) {
      const lay = f.layout();
      const p = lay.pages[page];
      const y = (all[0]?.y ?? 0) + dy;
      const to = p ? this.paraOnPage(lay, page, y, after, until) : -1;
      if (!p || to < 0) break;
            const r = (v: number) => Math.round(v * 100) / 100;
      this.anchorTo(to, all.map((b) => {
        const { align: _a, ...fl } = floatOf(f.t.objects[b.id])!;
        const y0 = fromPara(fl) ? floatTop(lay, to, b.id)!.y : p.top + (fl.yFrom === 'margin' ? p.setup.top : 0);
        return { id: b.id, fl: { ...fl, x: r(b.x + dx - (fl.xFrom === 'page' ? p.x : this.pageLeft(lay, page))), y: r(b.y + dy - y0) } };
      }));
      const now = boxesOf(f, [all[0].id])[0];
      if (!now) return true;
      const on = now.page ?? pageAtY(f.layout(), now.y);
      // (it took the paragraph to the next page, with no room left for its first line under the figure: one above that)
      if (on > page) until = to;
      else if (on !== page) after = to;
      else if (k >= 5 || Math.abs(now.y - y) < 0.5) return true;
    }
    f.ed.update(was, null, ...sel);
    if (!quiet) this.noParaOn(page, all[0].id);
    return false;
  }

  /** Move floating figures' characters to the start of a paragraph, each floating as given (the first one picked), in the step of Undo before. Which is drawn over which stays. */
  private anchorTo(para: number, items: { id: number; fl: Float }[]): void {
    const f = this.file!;
    const offsets = objectOffsets(f.t.runs);
    let runs = f.t.runs;
    const moving = items.filter((m) => offsets.has(m.id)).sort((a, b) => offsets.get(b.id)! - offsets.get(a.id)!).map((m) => {
      const at = offsets.get(m.id)!;
      const run = rt.sliceRuns(runs, at, at + 1);
      runs = rt.replaceRange(runs, at, at + 1, []);
      return { m, run };
    });
    const target = paraRange(rt.plainText(runs), para).start;
    const objects = { ...f.t.objects };
    // (from the last to the first: in the paragraph they are in the order they had)
    for (const { m, run } of moving) {
      runs = rt.replaceRange(runs, target, target, run);
      objects[m.id] = { ...objects[m.id], float: m.fl } as DocObject;
    }
    const picked = target + Math.max(0, moving.length - 1 - moving.findIndex((v) => v.m === items[0]));
    f.ed.update(sameStack(f.t, { ...f.t, runs, objects } as DocText), null, picked, picked + 1);
  }

  /**
   * After a floating figure is dragged: it belongs to the paragraph it was dropped beside
   * (its character moves to the start of that paragraph), so it moves with that text from now on.
   */
  private reanchor(id: number, others: number[] = [], dragged?: FloatBoxAt[]): void {
    const f = this.file!;
    const lay = f.layout();
    const offsets = objectOffsets(f.t.runs);
    const text = f.ed.text;
    // each figure anchored to a paragraph, with where its anchor and its top are now (one hidden, of its group: where it would be)
    // (one of the group on another page: at its place there, on the dragged figure's page, where it goes with it)
    const own = boxesOf(f, [id])[0];
    const boxes = boxesOf(f, [id, ...others]).map((b) => (own ? boxOnPage(lay, b, pageOfBox(lay, own)) : b));
    // (then all of it is put there as one, whatever each is measured from, as a group dropped on another page is)
    if (own && boxesOf(f, others).some((b) => pageOfBox(lay, b) !== pageOfBox(lay, own))) {
      // (each as it was when the drag began and as far on as the pointer went, not from where its own page's edge stopped it: the group keeps its spacing)
      this.floatOnPage(pageOfBox(lay, own), dragged ?? boxes);
      return;
    }
    // (a group let go past the page's edge: moved back onto it as one, where the edge would stop each figure by itself and close the space between them)
    // (not where no pages show: that would change their places on the printed page, unseen; nor ink, which may hang off the page)
    if (own && others.length && dragged && !continuous(f.view.kind) && ![id, ...others].some((x) => isInkObject(f.t.objects[x]))) {
      const back = this.onPageAt(lay, pageOfBox(lay, own), dragged);
      if ((Math.abs(back.dx) > 0.01 || Math.abs(back.dy) > 0.01) && this.floatOnPage(pageOfBox(lay, own), dragged, true)) return;
    }
    const members = [...others, id].flatMap((x) => {
      const fl = floatOf(f.t.objects[x]);
      const placed = boxes.find((b) => b.id === x);
      const at = offsets.get(x);
      if (!fl || (fl.yFrom && fl.yFrom !== 'para') || !placed || at === undefined) return [];
      return [{ x, fl, from: paraAt(text, at), topY: placed.y, page: placed.page ?? pageAtY(lay, placed.y) }];
    });
    const lead = members.find((m) => m.x === id);
    if (!lead) return;
    // the paragraph whose top is the last one above the dragged figure's top on its page
    let to = lead.from;
    let best = -Infinity;
    lay.paraTops.forEach((_, i) => { const pt = floatTop(lay, i, id)!; if (pt.page === lead.page && pt.y <= lead.topY + 0.5 && pt.y > best) { best = pt.y; to = i; } });
    if (best === -Infinity) {
      // above every paragraph's top on its page: the first paragraph on the page
      const first = lay.paraTops.findIndex((pt) => pt.page === lead.page);
      if (first >= 0) to = first;
    }
    // (one that text goes round, dropped across the bottom margin beside its own paragraph: up from the margin)
    const across = this.onPageAt(lay, lead.page, boxes), over = across.dy < 0 && !!across.all.find((b) => b.id === id)?.beside;
    // (the group's other members to that paragraph too, in the same step, so the group never comes apart)
    if (members.every((m) => m.from === to)) { if (over) this.floatOnPage(lead.page, boxes, true); return; }
    // (the dragged figure first: it stays selected)
    this.anchorTo(to, [lead, ...members.filter((m) => m !== lead)].map((m) => ({ id: m.x, fl: { ...m.fl, y: m.topY - floatTop(lay, to, m.x)!.y } })));
    // (one that text goes round, dropped across the bottom margin, takes its new paragraph to the next page with it: kept on
    // this page instead, up from the margin, as one dropped on another page is)
    const now = f.layout().objects.find((o) => o.id === id);
    if (now && now.page !== lead.page && !this.floatOnPage(lead.page, boxes, true)) this.noParaOn(lead.page, id);
  }

  /** Insert > Shapes: a shape from the library, as a drawing in the text at the caret (double-click to change it). */
  insertShape(geo: string): void {
    if (!this.file || !geoShapeStyle(geo)) return;
    // icons stay pictures of themselves (drawings); other shapes are drawn on the page, as in PowerPoint
    if (geoDef(geo).icon) {
      const look = geoShapeStyle(geo)!;
      const d = new Doc();
      const [w, h] = geoDef(geo).size;
      d.edit('Shape', () => d.addShape({ ...look, x1: 0, y1: 0, x2: w, y2: h } as Omit<Shape, 'id'>));
      this.insertObject({ kind: 'drawing', contents: d.contents() }, 'Insert Shape');
      this.focus();
      return;
    }
    this.placeNext = { geo };
    this.view.scroller.style.cursor = 'crosshair';
    this.host.flash(`Drag on the page to draw the ${geoDef(geo).name.toLowerCase()}, or click for one of its usual size (Esc to stop).`, 5000);
    this.focus();
  }

  /**
   * A shape drawn on the page (Insert > Shapes): floating, with the text wrapping round it, in
   * the library's colours. A click and type, or a double-click, writes in it.
   */
  private placeShape(geo: string, r: Rect): void {
    const f = this.file;
    const look = geoShapeStyle(geo);
    if (!f || !look) return;
    this.stopBox();
    const def = geoDef(geo);
    const drawn = r.x2 - r.x1 >= 6 && r.y2 - r.y1 >= 6;
    const w = drawn ? r.x2 - r.x1 : def.size[0], h = drawn ? r.y2 - r.y1 : def.size[1];
    const lay = f.layout();
    const ed = f.ed;
    const para = this.paraBeside(lay, r.x1, r.y1);
    const start = paraRange(ed.text, para).start;
    const top = lay.paraTops[para];
    const rd = (x: number) => Math.round(x * 100) / 100;
    const id = nextObjectId(f.t);
    const N = styleOf(f.t, {});
    const shape: DocObject = {
      kind: 'textbox', geo, runs: [{ ...runStyleOf(N), text: '' }], paras: [{ align: 'center' }], w: rd(w), h: rd(h),
      ...(look.filled ? { fill: look.fillColor ?? look.color ?? '#000000' } : {}),
      ...(look.lineWidth ? { look: { frame: look.lineWidth, frameColor: look.color ?? '#000000' } } : {}),
      float: { wrap: 'square', x: rd(r.x1 - this.pageLeft(lay, top?.page ?? 0)), y: rd(top ? r.y1 - top.y : 0) },
    };
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: shape } } as DocText, 'Insert Shape')) return;
    ed.replace(start, start, [objectRun(id, ed.typingStyle())], undefined, null);
    ed.select(start, start + 1);
    this.focus();
  }

  /** Insert > Diagram: a SmartArt-style diagram from text, as a drawing in the text at the caret (double-click to change it). */
  async insertDiagram(): Promise<void> {
    if (!this.file || !this.host.editDiagram) return;
    const f = this.file;
    const c = await this.host.editDiagram(null);
    if (!c || this.file !== f) { this.focus(); return; }
    this.insertObject({ kind: 'drawing', contents: c }, 'Insert Diagram');
    this.focus();
  }

  /** Insert > Text Box: a box of text on the page, at the left margin beside the paragraph the caret is in (beside the caret's line, when that is on a later page than the paragraph starts on). */
  insertTextBox(): void {
    const f = this.file!;
    this.stopBox();
    const ed = f.ed;
    const text = ed.text;
    const p = paraAt(text, ed.start);
    const start = paraRange(text, p).start;
    const lay = f.layout();
    let line: (typeof lay.text.lines)[number] | undefined;
    for (const l of lay.text.lines) if (l.para === p && l.start <= ed.start) line = l;
    const page = line ? pageAtY(lay, line.y) : 0;
    const id = nextObjectId(f.t);
    const N = styleOf(f.t, {});
    const box: DocObject = {
      kind: 'textbox', runs: [{ ...runStyleOf(N), text: '' }], w: 2 * INCH, fill: '#ffffff', look: { frame: 0.75 },
      float: { wrap: 'square', x: 0, y: 0 },
    };
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: box } } as DocText, 'Insert Text Box')) return;
    ed.replace(start, start, [objectRun(id, ed.typingStyle())], undefined, null);
    if (line && lay.paraTops[p] && lay.paraTops[p].page !== page) this.floatOnPage(page, [{ id, x: this.pageLeft(lay, page), y: line.y - (line.above ?? line.ascent) }]);
    this.startBox(id);
  }

  /**
   * Insert > Figure: an empty figure where its area was drawn on the page (a click gives one
   * 3 × 2 in), with text wrapping round it; drawing starts in it at once.
   */
  private insertFigure(r: Rect): void {
    const f = this.file;
    if (!f) return;
    this.stopBox();
    const w = r.x2 - r.x1 >= 18 && r.y2 - r.y1 >= 18 ? r.x2 - r.x1 : 3 * INCH, h = r.x2 - r.x1 >= 18 && r.y2 - r.y1 >= 18 ? r.y2 - r.y1 : 2 * INCH;
    const lay = f.layout();
    const ed = f.ed;
    // in the paragraph beside where it was drawn
    const para = this.paraBeside(lay, r.x1, r.y1);
    const start = paraRange(ed.text, para).start;
    const id = nextObjectId(f.t);
    const rd = (x: number) => Math.round(x * 100) / 100;
    const top = lay.paraTops[para];
    const fig: DocObject = {
      kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] },
      frame: { x: 0, y: 0, w: rd(w), h: rd(h) },
      float: { wrap: 'square', x: rd(r.x1 - this.pageLeft(lay, top?.page ?? 0)), y: rd(top ? r.y1 - top.y : 0) },
    };
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: fig } } as DocText, 'Insert Figure')) return;
    ed.replace(start, start, [objectRun(id, ed.typingStyle())], undefined, null);
    ed.select(start, start + 1);
    this.redraw();
    this.editFigure(id);
  }

  /** Convert Structure to Figure: the structure gets an area of its own, just round it (resize it with its corner handle). */
  private makeFigure(id: number): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'drawing' || o.frame) return;
    const b = figures.record(o.contents, f.t.drawingStyle).pic?.box;
    if (!b) return;
    const r = (x: number) => Math.round(x * 100) / 100;
    if (!this.putObject(id, { ...o, frame: { x: r(b.x1), y: r(b.y1), w: r(b.x2 - b.x1), h: r(b.y2 - b.y1) } }, 'Convert Structure to Figure')) return;
    this.host.flash('It is a figure now: drag its corner handle to give it room, and drawing in it won\'t move the text around it.', 6000);
  }

  /** Fit Figure to Structure (its area just round what is drawn), or Convert Figure to Structure (a plain structure again). */
  private fitFigure(id: number, remove: boolean): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'drawing' || !o.frame) return;
    const b = emptyContents(o.contents) ? null : figures.record(o.contents, f.t.drawingStyle).pic?.box;
    if (!b) { this.host.flash('The figure is empty: double-click it to draw in it, or press Delete to remove it.'); return; }
    const { frame: fr, ...rest } = o;
    const r = (x: number) => Math.round(x * 100) / 100;
    const next: DocObject = remove ? rest : { ...o, frame: { x: r(b.x1), y: r(b.y1), w: r(b.x2 - b.x1), h: r(b.y2 - b.y1) } };
    // a floating one keeps its structures where they are on the page
    const at = f.layout().objects.find((x) => x.id === id);
    const k = at ? at.w / Math.max(1e-6, fr.w) : 1;
    if (o.float && next.kind === 'drawing') next.float = { ...o.float, x: o.float.x + (b.x1 - fr.x) * k, y: o.float.y + (b.y1 - fr.y) * k };
    this.putObject(id, next, remove ? 'Convert Figure to Structure' : 'Fit Figure');
  }

  // ---------------------------------------------------------------- commands

  /** Why the picked figure can't float on the page, or null (it can, or none is picked). */
  private placeRefused(): string | null {
    const id = this.pickedObject();
    return id !== null && this.file ? staysInLine(this.file.t, id) : null;
  }

  /** Why a command can't run now (its greyed button's and menu item's reason), null when it can, undefined when it has no check. */
  cannotRun(cmd: string): string | null | undefined {
    const b = this.file?.box;
    if (cmd === 'para-sort' && b && !b.cell) return SORT_IN_BOX;
    // (only the document's own lines are numbered and hyphenated)
    if (b && (cmd === 'linenums-suppress' || cmd === 'hyphen-para')) return LINES_IN_BOX;
    // (Position and Wrap Text: a figure in a cell, header, note or text box stays in its line)
    if (/^(arrange-position|wrap-(square|topBottom|behind|front))$/.test(cmd)) {
      const stays = this.placeRefused();
      if (stays) return stays;
    }
    const why = whyNotInHeader(cmd, this.file);
    if (why || !STYLE_COMMANDS.test(cmd)) return why;
    return this.file?.box ? STYLE_IN_BOX : null;
  }

  /** Run a command from the ribbon, the menus or a key. False when it doesn't apply here. */
  run(cmd: string): boolean {
    commandRun(cmd);
    this.left = null;
    return this.runNow(cmd);
  }

  /** The cell, text box, note or header that a command left to work on the document, as it was typed in, for goBack. */
  private left: { f: DocFile; id: number; cell?: { r: number; c: number }; hf?: { page: number; kind: 'header' | 'footer' }; start: number; end: number; t: DocText; caret: [number, number] } | null = null;

  /** Typing goes on in the text that a command left, as it was selected, unless the cursor was moved since. `same`: only if the document is as it was (a protected one that turned the command away). */
  private goBack(same = false): void {
    const l = this.left;
    if (!l) return;
    this.left = null;
    const { f } = l;
    if (this.file !== f || f.box || (same && f.t !== l.t) || f.ed.start !== l.caret[0] || f.ed.end !== l.caret[1]) return;
    if (!(l.hf ? this.startHf(l.hf.page, l.hf.kind) : l.cell ? this.startCell(l.id, l.cell.r, l.cell.c) : this.startBox(l.id))) return;
    f.box!.ed.select(l.start, l.end);
    this.focus();
  }

  /** After a command that asks first: when it was canceled, or failed, so that the document is as it was, typing goes on where it was. */
  private thenBack(asked: Promise<unknown>): void {
    void asked.finally(() => this.goBack(true));
  }

  private runNow(cmd: string): boolean {
    const f = this.file;
    if (!f) return false;
    // (said before the header or footer is left: what is typed there goes on)
    const why = this.cannotRun(cmd);
    if (why) { this.host.flash(why, 7000); this.updateRibbon(); this.focus(); return true; }
    // (a citation picked in a note, text box or cell is the one Insert Citation and Zotero edit, though they leave it)
    const cite = f.box && /^(insert-citation|zotero-cite)$/.test(cmd) ? this.pickedField('cite')?.id : undefined;
    // in a text box, the text buttons work on its text; other commands leave it first
    if (f.box && !BOX_COMMANDS.test(cmd) && !(f.box.cell && CELL_COMMANDS.test(cmd)) && !(f.box.hf && HF_COMMANDS.test(cmd))
      && !(!f.box.hf && MARK_COMMANDS.test(cmd)) && !((PICKED_COMMANDS.test(cmd) || (cmd === 'insert-caption' && this.boxTakes(f, 'seq'))) && this.pickedObject() !== null) && !STAY_COMMANDS.test(cmd) && !this.boxTakes(f, TEXT_INSERTS.get(cmd))) {
      // (a command on the figure selected in a header never works on one selected in the text before)
      const { id, cell, hf, ed } = f.box, { start, end } = ed, figure = hf && this.pickedObject() !== null;
      this.stopBox('beside');
      if (figure && this.pickedObject() !== null) f.ed.setCaret(f.ed.end);
      this.left = { f, id, ...(cell ? { cell } : {}), ...(hf ? { hf } : {}), start, end, t: f.t, caret: [f.ed.start, f.ed.end] };
    }
    if (cmd === 'doc-indent') { this.indentMore(); this.focus(); return true; }
    if (BLOCK_COMMANDS.test(cmd)) {
      let ran = false;
      if (this.onBlock(() => { ran = this.run(cmd); })) return ran;
    }
    if (/^table-/.test(cmd)) { this.tableCommand(cmd); return true; }
    if (/^outline-/.test(cmd)) { this.outlineCommand(cmd); return true; }
    const kind = VIEW_COMMANDS[cmd];
    if (kind) { this.setViewKind(kind); return true; }
    if (this.applySimilar(cmd)) { this.focus(); return true; }
    const ed = this.ed;
    const style = (id: string) => {
      const [a, b] = wholeLines(f.t, ...ed.selectedParas());
      ed.update(setParaStyle(withStyle(f.t, id), a, b, id), 'Style');
    };
    const line = (v: number) => ed.setSelectedParas({ line: Math.abs(v - 1) < 1e-6 ? undefined : v }, 'spacing');
    if (cmd.startsWith('style-id:')) { style(cmd.slice(9)); this.focus(); return true; }
    const bd = /^border-(bottom|top|left|right|none|all|outside|inside|horizontal)$/.exec(cmd);
    if (bd) { this.paragraphs.border(bd[1] as BorderChoice); return true; }
    if (cmd === 'para-border-last') { this.paragraphs.border(this.paragraphs.last); return true; }
    // Insert > Cover Page: its gallery (from Search Commands), a design from it, or Remove
    if (cmd === 'cover-page') { this.ribbon.querySelector<HTMLElement>('#doc-cover')?.parentElement?.querySelector<HTMLButtonElement>(':scope > .rb-fly-btn')?.click(); return true; }
    const cover = /^cover-(.+)$/.exec(cmd);
    if (cover) {
      // (the gallery's list holds no choice of its own: each pick is a command)
      const sel = this.ribbon.querySelector<HTMLSelectElement>('#doc-cover');
      if (sel) sel.value = '';
      if (cover[1] === 'remove') this.inserts.removeCover(); else void this.inserts.cover(cover[1]);
      return true;
    }
    const design = /^design-(theme|fonts|colors|styleset|spacing)-(.+)$/.exec(cmd);
    if (design) { this.design(design[1], design[2]); this.focus(); return true; }
    const pick = /^(case|multilevel|bulletlib|watermark)-(.*)$/.exec(cmd);
    if (pick) { this.pickCommand(pick[1], pick[2]); this.focus(); return true; }
    const align = (j: 'left' | 'center' | 'right' | 'justify') => ed.setSelectedParas({ align: j === 'left' ? undefined : j }, 'align');
    switch (cmd) {
      case 'text-to-table': this.thenBack(this.tables.textToTableDialog()); break;
      case 'nav-pane': this.nav.toggle(); this.updateRibbon(); break;
      // Home > Show/Hide ¶: marks for spaces, tabs and paragraph ends, on screen only
      case 'show-marks':
        {
          // (every pane: with the split pane worked in, this.view is that pane, and the upper one changes too)
          const on = !this.view.showMarks;
          for (const v of this.views) v.showMarks = on;
          if (this.split) this.split.view.showMarks = on;
        }
        this.updateRibbon();
        this.redraw();
        return true;
      case 'doc-align-left': align('left'); break;
      case 'doc-align-center': align('center'); break;
      case 'doc-align-right': align('right'); break;
      case 'doc-justify': align('justify'); break;
      case 'style-normal': style('Normal'); break;
      case 'style-title': style('Title'); break;
      case 'style-h1': style('Heading1'); break;
      case 'style-h2': style('Heading2'); break;
      case 'style-h3': style('Heading3'); break;
      case 'style-caption': style('Caption'); break;
      case 'style-h4': case 'style-h5': case 'style-h6': case 'style-h7': case 'style-h8': case 'style-h9': style(`Heading${cmd.slice(7)}`); break;
      case 'styles-pane': this.stylesPane.toggle(this.ribbonButton('styles-pane')); return true;
      // the Styles group's corner button opens the Styles pane, as Word's does (not the Style box)
      case 'styles-launcher': this.stylesPane.toggle(this.ribbonButton('styles-launcher')); return true;
      case 'doc-strike': ed.toggle('strike'); break;
      case 'doc-small-caps': ed.toggle('smallCaps'); break;
      case 'doc-all-caps': ed.toggle('allCaps'); break;
      case 'change-case': {
        // Word's Shift+F3: UPPERCASE, then lowercase, then Capitalize Each Word
        // (with nothing selected: the word at the caret, which is what changes)
        const [a, b] = ed.collapsed ? wordAt(ed.text, ed.start) : [ed.start, ed.end];
        const text = ed.text.slice(a, b);
        const letters = text.replace(/[^\p{L}]/gu, '');
        ed.changeCase(letters && letters === letters.toUpperCase() ? 'lower' : letters && letters === letters.toLowerCase() ? 'title' : 'upper');
        break;
      }
      case 'clear-formatting': case 'clear-char-formatting': {
        if (f.box) {
          // as in the body (clearFormatting): a formula stays a formula, and a link keeps its link look
          const plainOf = (s: rt.RunStyle): Partial<rt.RunStyle> => { const { formula: _f, ...plain } = rt.clearPatch(s); return plain; };
          // (with nothing selected: the whole text of the cursor's paragraph, as in the body; Clear Text Formatting, Word's Ctrl+Space, only what is typed next)
          const para = ed.collapsed && cmd === 'clear-formatting' ? paraRange(ed.text, paraAt(ed.text, ed.focus)) : null;
          const range = para ? { start: para.start, end: Math.min(ed.text.length, para.end + 1) } : { start: ed.start, end: ed.end };
          // (the runs there, in the order setStyleEach visits them)
          const hit: TextRun[] = [];
          let at = 0;
          for (const r of ed.t.runs) { if (Math.min(range.end, at + r.text.length) > Math.max(range.start, at)) hit.push(r); at += r.text.length; }
          let k = 0;
          const clearText = () => {
            if (hit.length) ed.setStyleEach((s) => { const plain = plainOf(s), r = hit[k++]; return r.link ? { ...plain, color: r.color, underline: r.underline } : plain; }, range);
            if (ed.collapsed) ed.setStyle(plainOf(ed.typingStyle())); // (and what is typed next)
          };
          if (cmd === 'clear-char-formatting') { clearText(); break; }
          // the paragraphs too: as they are in a new box (the text last, so what is typed next with nothing selected is plain)
          const [a, b] = ed.selectedParas();
          ed.together(() => {
            ed.update({ ...ed.t, paras: fitParas(ed.t.paras, paraCount(ed.text)).map((p, i) => (i < a || i > b ? p : clearBoxPara(p))) }, 'Clear Formatting');
            clearText();
          });
          break;
        }
        const [a, b] = ed.selectedParas();
        // (Word's Ctrl+Space with nothing selected: only what is typed next, in the look of its paragraph's style)
        if (ed.collapsed && cmd === 'clear-char-formatting') {
          const now = ed.typingStyle(), { formula: _f, ...plain } = rt.clearPatch(now);
          // (typing on in a link: still shown as one)
          ed.setStyle({ ...plain, ...runStyleOf(styleOf(f.t, ed.currentPara())), ...(now.link ? { color: now.color, underline: now.underline } : {}) });
          break;
        }
        ed.update(clearFormatting(f.t, ed.start, ed.end, a, b, cmd === 'clear-char-formatting'), cmd === 'clear-formatting' ? 'Clear Formatting' : 'Clear Text Formatting');
        break;
      }
      case 'para-tabs': void this.tabsDialog(); return true;
      case 'view-ruler': this.setRuler(!this.ruler.shown); return true;
      case 'page-color-none': this.setPageLook({ pageColor: undefined }, 'Page Color'); break;
      case 'page-borders': void this.pageBorders().finally(() => this.goBack()); return true;
      case 'line-single': line(1); break;
      case 'line-1-5': line(1.5); break;
      case 'line-double': line(2); break;
      case 'font-bigger': case 'font-smaller': {
        const paraSize = styleOf(f.t, ed.currentPara()).size;
        const sizes = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
        const step = (cur: number) => cmd === 'font-bigger' ? sizes.find((s) => s > cur + 1e-6) ?? cur + 2 : [...sizes].reverse().find((s) => s < cur - 1e-6) ?? Math.max(1, cur - 1);
        // (each run of a selection steps from its own size)
        ed.setStyleEach((s) => ({ size: step(s.size ?? paraSize) }));
        break;
      }
      case 'doc-bold': ed.toggle('bold'); break;
      case 'doc-italic': ed.toggle('italic'); break;
      case 'doc-underline': ed.toggle('underline'); break;
      case 'doc-sub': ed.toggle('sub'); break;
      case 'doc-sup': ed.toggle('sup'); break;
      case 'doc-formula': ed.toggle('formula'); break;
      case 'doc-stereo-italic': applyFormat(ed, { kind: 'stereo' }); break;
      case 'doc-raise-charges': chargeNote.text = ''; applyFormat(ed, { kind: 'charges' }); if (chargeNote.text) this.host.flash(chargeNote.text, 6000); break;
      case 'doc-highlight': {
        const on = ed.currentStyle().highlight;
        this.setTextStyle({ highlight: on && on === this.highlighter ? undefined : this.highlighter });
        break;
      }
      case 'doc-highlight-menu': this.highlightMenu(); return true;
      case 'doc-bullets': ed.list('bullet'); break;
      case 'doc-numbering': ed.list('number'); break;
      case 'doc-outdent': ed.indent(-1); break;
      case 'page-break': this.pageBreak(); break;
      case 'col-break': this.pageBreak(true); break;
      case 'select-all': this.cellRange = null; ed.selectAll(); break;
      case 'undo': this.undo(false); break;
      case 'redo': this.undo(true); break;
      case 'insert-structure': this.drawNew(); break;
      case 'insert-figure': this.placeNext = {}; this.view.scroller.style.cursor = 'crosshair'; this.host.flash('Drag on the page to draw the figure\'s area (Esc to stop). Text wraps around it; double-click it to draw in it.', 6000); break;
      case 'make-figures': this.figureOffer.start(f); break;
      case 'make-figure': { const id = this.pickedObject(); if (id !== null) this.makeFigure(id); break; }
      case 'figure-fit': { const id = this.pickedObject(); if (id !== null) this.fitFigure(id, false); break; }
      case 'remove-figure': { const id = this.pickedObject(); if (id !== null) this.fitFigure(id, true); break; }
      case 'structure-from-name-doc': case 'name-to-structure': this.thenBack(this.fromName()); break;
      case 'insert-picture': this.thenBack(this.insertPicture()); break;
      case 'insert-object': this.thenBack(this.insertEmbedded()); break;
      case 'paste-object': this.thenBack(this.pasteObject()); break;
      case 'open-object': { const id = this.pickedObject(); const o = id !== null ? f.t.objects[id] : undefined; if (id === null || o?.kind !== 'picture' || !o.embed) { this.host.flash('Click an embedded object first (or double-click it).'); this.goBack(true); break; } void this.openEmbedded(id); break; }
      case 'insert-text-box': this.insertTextBox(); break;
      case 'wrap-inline': case 'wrap-square': case 'wrap-topBottom': case 'wrap-behind': case 'wrap-front': {
        const id = this.pickedObject() ?? (f.box && !f.box.hf ? f.box.id : null) ?? this.arranging.onRibbon();
        if (id === null) { this.host.flash('Click a structure, picture or text box first, then choose how text wraps around it.'); this.goBack(true); break; }
        this.setWrap(id, cmd.slice(5) as WrapKind | 'inline');
        break;
      }
      case 'insert-table': this.thenBack(this.insertTable()); break;
      case 'insert-chart': this.insertChart(); break;
      case 'edit-chart': { const id = this.pickedObject(); const o = id !== null ? f.t.objects[id] : undefined; if (id === null || o?.kind !== 'picture' || !o.chart) { this.host.flash('Click a chart first (or double-click it).'); this.goBack(true); break; } this.editChart(id); break; }
      case 'pic-remove-bg': { const id = this.formatTarget(); if (id !== null) void this.formatPicture(id); break; }
      // (as Word's Reset Picture: the looks go, the crop and size stay; taking the crop off and
      // leaving the height would stretch a picture cropped to proportions)
      case 'pic-reset': { const id = this.formatTarget(); if (id !== null) this.setPictureFx(id, { bright: undefined, contrast: undefined, sharpen: undefined, recolor: undefined, alpha: undefined, clear: undefined, bg: undefined, shape: undefined }, undefined, 'Reset Picture'); break; }
      case 'picture-format': { const id = this.arranging.onRibbon(); const o = id !== null ? f.t.objects[id] : undefined; if (id === null || o?.kind !== 'picture' || o.chart || o.embed) { this.host.flash(o?.kind === 'picture' && o.embed ? 'An embedded object shows its program\'s picture: change it by opening the object.' : 'Click a picture first.'); this.goBack(true); break; } void this.formatPicture(id); break; }
      case 'alt-text': this.thenBack(this.altText()); break;
      case 'make-editable': void this.makeEditable(lastEditStyle()); break;
      case 'make-editable-match': void this.makeEditable('match'); break;
      case 'make-editable-default': void this.makeEditable('default'); break;
      case 'make-editable-window': this.makeEditableWindow(); break;
      case 'revert-to-picture': this.revertToPicture(); break;
      case 'compare-original': this.compareOriginal(); break;
      case 'convert-to-figure': this.convertToFigure(); break;
      case 'trace-original': this.setTrace({ on: !this.traceNow()?.on }); break;
      case 'insert-caption': this.thenBack(this.insertCaption()); break;
      case 'cross-reference': this.thenBack(this.crossReference()); break;
      case 'compound-number': this.thenBack(this.compoundNumber()); break;
      case 'si-link': void this.siUi.linkMenu(); break;
      case 'si-compound': void this.siUi.insertCompound(); break;
      case 'si-reference': void this.siUi.insertReference(); break;
      case 'si-check': void this.siUi.showCheck(); break;
      case 'si-update': void this.siUi.update(true, true); break;
      case 'si-renumber': void this.siUi.renumberSi(); break;
      case 'insert-citation': this.thenBack(this.insertCitation(cite)); break;
      case 'zotero-cite': this.thenBack(this.zotero('addEditCitation', cite)); break;
      case 'zotero-bib': this.thenBack(this.zotero('addEditBibliography')); break;
      case 'zotero-refresh': void this.zotero('refresh'); break;
      case 'zotero-prefs': this.thenBack(this.zotero('setDocPrefs')); break;
      case 'zotero-unlink': void this.zotero('removeCodes'); break;
      case 'insert-bibliography': this.insertBibliography(); break;
      case 'insert-toc': this.thenBack(this.insertToc()); break;
      case 'insert-tof': this.thenBack(this.insertTof()); break;
      case 'mark-entry': this.thenBack(this.indexes.markEntry()); break;
      case 'insert-index': this.thenBack(this.indexes.insertIndex()); break;
      case 'mark-citation': this.thenBack(this.indexes.markCitation()); break;
      case 'insert-toa': this.thenBack(this.indexes.insertToa()); break;
      case 'restrict-editing': this.thenBack(this.indexes.restrictEditing()); break;
      case 'insert-form-text': this.thenBack(this.indexes.insertFormField('text')); break;
      case 'insert-form-check': this.thenBack(this.indexes.insertFormField('check')); break;
      case 'insert-form-drop': this.thenBack(this.indexes.insertFormField('drop')); break;
      case 'insert-footnote': this.insertNote(false); break;
      case 'insert-endnote': this.insertNote(true); break;
      case 'note-options': void this.noteOptions().finally(() => this.goBack()); break;
      case 'insert-equation': this.thenBack(this.insertEquation()); break;
      case 'insert-link': this.thenBack(this.editLink()); break;
      case 'remove-link': if (!ed.linkHere()) { this.host.flash('Put the cursor in a link first.'); break; } ed.removeLink(); break;
      case 'open-link': { const l = ed.linkHere(); if (!l) { this.host.flash('Put the cursor in a link first.'); break; } void followLink(l.link); break; }
      case 'insert-bookmark': this.thenBack(this.bookmarkDialog()); break;
      case 'insert-date': this.thenBack(this.inserts.dateTime()); return true;
      case 'doc-go-to': this.thenBack(this.goToDialog()); return true;
      case 'select-similar': this.selectSimilar(); return true;
      case 'insert-field': this.thenBack(this.inserts.field()); return true;
      case 'doc-property': this.thenBack(this.inserts.property()); return true;
      case 'doc-properties': void this.inserts.properties().finally(() => this.goBack()); return true;
      case 'blank-page': this.inserts.blankPage(); break;
      case 'remove-cover': this.inserts.removeCover(); break;
      case 'borders-shading': void this.paragraphs.bordersDialog(); return true;
      case 'shading-none': this.paragraphs.shade(undefined); break;
      case 'para-sort': void this.paragraphs.sortDialog(); return true;
      case 'spelling-grammar': this.proofing.spelling(this.ribbonButton('spelling-grammar')); return true;
      case 'thesaurus': void this.proofing.lookUp(this.ribbonButton('thesaurus')); return true;
      case 'word-count': { const f = this.file; if (!f) return true; const lay = f.layout(); this.proofing.wordCount(lay.pages.length, lay.text.lines.length, this.ribbonButton('word-count')); return true; }
      case 'edit-equation': { const m = this.pickedMath(); if (m === null) { this.host.flash('Click an equation first (or double-click it).'); this.goBack(true); break; } this.thenBack(this.editEquation(m)); break; }
      case 'track-changes': void this.toggleTracking().finally(() => this.goBack()); break;
      case 'review-name': void this.askReviewName().finally(() => this.goBack()); break;
      case 'design-default': this.thenBack(this.designDefault()); return true;
      case 'selection-pane': this.arranging.selectionPane(this.ribbonButton('selection-pane')); return true;
      case 'markup-all': case 'markup-simple': case 'markup-none': case 'markup-original': {
        const f = this.file;
        if (!f) return true;
        f.review = { ...f.review, mode: cmd.slice(7) as MarkupView };
        this.view.paint();
        // (the Linked SI panel compares what the view shows)
        this.siPanel.refresh();
        break;
      }
      case 'compare-docs': case 'combine-docs': this.thenBack(this.compare(cmd === 'combine-docs')); break;
      case 'new-comment': this.thenBack(this.comments.add()); return true;
      case 'delete-comment': this.comments.remove(); break;
      case 'delete-all-comments': this.comments.removeAll(); break;
      case 'resolve-comment': this.comments.toggleResolved(); break;
      case 'next-comment': case 'prev-comment': this.comments.step(cmd === 'next-comment'); return true;
      case 'show-comments': this.comments.toggleShown(); this.updateRibbon(); break;
      case 'accept-change': case 'reject-change': this.decideChange(cmd === 'accept-change'); break;
      case 'accept-all': case 'reject-all': this.decideAll(cmd === 'accept-all'); break;
      case 'next-change': case 'prev-change': this.goToChange(cmd === 'next-change'); break;
      case 'manage-references': void this.manageReferences().finally(() => this.goBack()); break;
      case 'edit-figure': { const id = this.pickedObject(); if (id === null) { this.host.flash('Click a structure or scheme first, then Edit Drawing (or double-click it).'); this.goBack(true); break; } this.editFigure(id, true); break; }
      case 'view-vertical': this.arrange(false, 1, false); break;
      case 'view-sideways': if (this.view.sideways) this.arrange(false, 1, false); else this.arrange(true, 1, true); break;
      case 'view-multiple': this.arrange(false, this.view.perRow > 1 ? 1 : 2, true); break;
      case 'view-one-page': this.arrange(this.view.sideways, 1, true); break;
      case 'view-split': this.setSplit(!this.split); this.focus(); break;
      case 'read-next': this.turn(1); break;
      case 'read-prev': this.turn(-1); break;
      case 'zoom-in': this.view.setZoom(this.view.zoom * 1.25); this.showZoom(); break;
      case 'zoom-out': this.view.setZoom(this.view.zoom * 0.8); this.showZoom(); break;
      case 'zoom-fit': this.view.fitWidth(); this.showZoom(); break;
      case 'zoom-actual': this.view.setZoom(ACTUAL); this.showZoom(); break;
      case 'find': case 'replace': this.find(cmd === 'replace'); return true;
      case 'paste': void this.paste(null); break;
      case 'copy': case 'cut': this.focus(); document.execCommand(cmd); break;
      case 'delete': this.focus(); if (!this.pageInk?.erase() && !this.clearBlock()) this.ed.deleteForward(); break;
      case 'font-box': {
        this.fontBox ??= new FontBox({
          look: () => (this.file ? this.ed.currentStyle() : null),
          apply: (patch) => { if (this.file) this.setTextStyle(patch); },
          changeCase: (mode) => { if (this.file && !this.onBlock((x) => x.changeCase(mode))) this.ed.changeCase(mode); },
          allCaps: () => { if (this.file && !this.onBlock((x) => x.toggle('allCaps'))) this.ed.toggle('allCaps'); },
        });
        this.fontBox.toggle(this.ribbonButton('font-box'));
        return true;
      }
      case 'box-para': case 'box-style': case 'box-page': case 'box-hf':
        this.panel.open(cmd.slice(4) as DocBoxKey);
        return true;
      case 'margins-custom': case 'paper-custom':
        this.panel.open('page', this.ribbonAnchor(cmd === 'paper-custom' ? '#doc-paper' : '#doc-margins'), cmd === 'paper-custom' ? 'pg-w' : 'pg-top');
        this.updateRibbon();
        return true;
      case 'header-edit': this.editHfHere('header'); return true;
      case 'hf-close': this.closeHf(); return true;
      case 'hf-goto': { const at = f.box?.hf; if (at) this.startHf(at.page, at.kind === 'header' ? 'footer' : 'header'); else this.editHfHere('header'); return true; }
      case 'hf-goto-header': this.editHfHere('header'); return true;
      case 'hf-goto-footer': this.editHfHere('footer'); return true;
      case 'hf-prev': this.hfStep(-1); return true;
      case 'hf-next': this.hfStep(1); return true;
      case 'hf-link': this.hfLink(); return true;
      case 'hf-align-tab': void this.hfAlignTab(); return true;
      case 'hf-first': case 'hf-odd-even': {
        // a section linked to the one before has its own Different First Page (Word's titlePg); its header and footer stay linked
        const page = cmd === 'hf-first' && f.box?.hf ? f.layout().pages[f.box.hf.page] : undefined;
        const mine = page ? sectionsOf(f.t)[page.section] : cmd === 'hf-first' ? this.section() : undefined;
        if (mine?.linked) {
          this.hfChange(() => f.ed.update(changeSection(f.t, mine.index, differentFirstPage(mine, !mine.hf.firstPage)), 'Different First Page'));
          this.updateRibbon();
          return true;
        }
        // (Different Odd & Even Pages is the whole document's, as in Word)
        if (cmd === 'hf-odd-even') this.hfChange(() => f.ed.update(setOddEven(f.t, !hasOddEven(f.t)), 'Different Odd & Even Pages'));
        else this.setSection((s) => differentFirstPage(s, !s.hf.firstPage), 'Different First Page');
        this.updateRibbon();
        return true;
      }
      case 'hf-show-text': this.hfShowText = !this.hfShowText; this.redraw(); this.updateRibbon(); return true;
      case 'hf-picture': this.thenBack(this.headerPicture()); return true;
      case 'hf-plain': this.headerPlain(); return true;
      case 'footer-edit': this.editHfHere('footer'); return true;
      case 'numbers-s': {
        this.setSection(({ hf }) => ({ hf: { ...hf, prefix: hf.prefix === 'S' ? '' : 'S', numbers: hf.numbers === 'none' ? 'footer-center' : hf.numbers } }), 'Page Numbers');
        break;
      }
      case 'page-number-format': this.thenBack(this.pageNumberFormat()); return true;
      default: {
        const m = /^(margins|paper|orient|numbers|columns|breaks|linenums|hyphen)-(.*)$/.exec(cmd);
        if (!m || !this.layoutCommand(m[1], m[2])) return false;
      }
    }
    this.focus();
    return true;
  }

  /** The pinned settings boxes were read from the settings. */
  boxesChanged(): void {
    this.panel.placeBoxes();
  }

  /** Find, and Find and Replace (Ctrl+F, Ctrl+H). */
  find(replace: boolean): void {
    this.finder.show(replace);
  }

  /** A picture dropped on the pages: it goes in the text at the caret. */
  dropPicture(bytes: Uint8Array, mime: string, /** The size in points it was copied at here (a chart); unset: 96 of its pixels to the inch. */ size?: { w: number; h: number }): void {
    const f = this.file;
    if (!f) return;
    const src = dataUrl(bytes, mime);
    const px = imageSize(bytes, mime) ?? { w: 400, h: 300 };
    this.insertObject({ kind: 'picture', src, w: size?.w ?? px.w * 0.75, h: size?.h ?? px.h * 0.75, px }, 'Insert Picture');
    this.focus();
  }

  /** The section the caret is in (its page setup, header and footer, numbering and line numbers). */
  private section(): Section {
    const f = this.file!;
    // the sections are worked out from the whole text: again only when the text changes
    if (this.sections?.t !== f.t) this.sections = { t: f.t, secs: sectionsOf(f.t) };
    // typing into a header: its section
    if (f.box?.hf) return this.sections.secs[f.box.hf.section] ?? this.sections.secs[0];
    return sectionAt(this.sections.secs, paraAt(f.ed.text, f.ed.focus));
  }
  private sections: { t: DocText; secs: Section[] } | null = null;

  /**
   * The section whose own settings (paper, margins, line numbers, number format) a command changes:
   * the caret's, or while a header is typed into, the one of the page it is on, which may show the
   * header of a section before it (`section` gives that one).
   */
  private pageSection(): Section {
    const sec = this.section(), at = this.file!.box?.hf;
    return (at && this.sections!.secs[this.file!.layout().pages[at.page]?.section ?? -1]) ?? sec;
  }

  /** The page setup of the section an object's character is in (the first section's for one not in the body's text). */
  private objectPage(id: number): PageSetup {
    const f = this.file!;
    if (this.sections?.t !== f.t) this.sections = { t: f.t, secs: sectionsOf(f.t) };
    const at = objectOffsets(f.t.runs).get(id);
    return (at === undefined ? this.sections.secs[0] : sectionAt(this.sections.secs, paraAt(f.ed.text, at))).page;
  }

  /**
   * Change the section the caret is in. A patch built from the section's settings is passed as a
   * function of the section: while a header is typed into, it is worked out after that header is
   * finished (which can change the section's `hf`), so it never puts back what finishing changed.
   */
  private setSection(patch: SectionPatch | ((sec: Section) => SectionPatch), label: string, index = this.section().index): void {
    const f = this.file!;
    this.hfChange(() => f.ed.update(changeSection(f.t, index, typeof patch === 'function' ? patch(sectionsOf(f.t)[index]) : patch), label));
  }

  // ---------------------------------------------------------------- headers and footers on the page

  /** Header & Footer > Show Document Text: the document's text faded while headers are edited (hidden when off). */
  private hfShowText = true;

  /**
   * Start typing into a page's header or footer on the page (Word's double-click on it): the
   * caret where it was clicked, or at its end; the Header & Footer tab in front.
   */
  private startHf(page: number, kind: 'header' | 'footer', at?: { x: number; y: number }): boolean {
    const f = this.file;
    if (!f || this.reading) return false;
    // (headers can't be seen with the white space hidden)
    if (this.view.hideSpace) this.setHideSpace(false);
    const was = !!f.box?.hf;
    const ed = f.editHf(page, kind);
    if (!ed) return false;
    ed.onTyped = (typed) => afterTyping(ed, typed);
    if (at) ed.setCaret(placeAt(ed.layout(), at.x, at.y));
    const lay = ed.layout();
    if (lay.lines.length && !this.holdView) this.view.reveal(lay.box);
    this.changed('selection');
    this.updateRibbon();
    if (!was) this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="hf"]')?.click();
    return true;
  }

  /** The header or footer of the page the caret is on (Insert > Header, Footer). */
  private editHfHere(kind: 'header' | 'footer'): void {
    const f = this.file;
    if (!f) return;
    if (continuous(f.view.kind)) this.setViewKind('print');
    const page = f.box?.hf ? f.box.hf.page : this.view.pageIndexAt(f.ed.caret().y1);
    this.startHf(page, kind);
  }

  /** Close Header and Footer: back to the document's text, its caret where it was. */
  private closeHf(): void {
    const f = this.file;
    if (!f?.box?.hf) return;
    this.stopBox();
    this.changed('selection');
    this.updateRibbon();
  }

  /**
   * A change to the headers' settings while one is typed into (Different First Page, Link to
   * Previous, the page numbers): the header is finished (plain text again if it is), the change
   * made, and typing goes on in the same page's header or footer.
   */
  private hfChange(change: () => void): void {
    const f = this.file!;
    const b = f.box;
    const at = b?.hf;
    if (!b || !at) { change(); this.typingAgain(); return; }
    const typed = b.again || b.ed.t !== b.start;
    f.endBox();
    const top = f.ed.lastStep;
    change();
    const again = typed || f.ed.lastStep !== top;
    if (this.startHf(Math.min(at.page, f.layout().pages.length - 1), at.kind) && f.box) f.box.again = again;
  }

  /**
   * A change to a style while a table cell, text box, note or header is typed into: its typing is
   * finished, as the change reaches its text too, and goes on in the changed text where it was.
   */
  private styleChange(change: () => void): void {
    const f = this.file!;
    const b = f.box;
    if (!b || b.hf) { this.hfChange(change); return; }
    const { id, cell } = b;
    const { anchor, focus } = b.ed;
    f.endBox();
    change();
    if (cell ? this.startCell(id, cell.r, cell.c) : this.startBox(id)) f.box?.ed.select(anchor, focus);
  }

  /** Header & Footer > Previous, Next: the header or footer before or after this one that is another (another section's, or the first page's). */
  private hfStep(dir: 1 | -1): void {
    const f = this.file;
    const at = f?.box?.hf;
    if (!f || !at) return;
    const pages = f.layout().pages;
    const keyOf = (i: number) => { const pg = pages[i]; return `${pg.section}|${hfKeyFor(pg.hf, at.kind, !!pg.starts, pg.n ?? i + 1)}`; };
    const here = keyOf(at.page);
    for (let i = at.page + dir; i >= 0 && i < pages.length; i += dir) {
      if (keyOf(i) !== here) { this.startHf(i, at.kind); return; }
    }
    this.host.flash(dir > 0 ? 'This is the last header or footer.' : 'This is the first header or footer.');
  }

  /** Header & Footer > Link to Previous: this section shows the one before's header and footer (or its own again). */
  private hfLink(): void {
    const f = this.file;
    const at = f?.box?.hf;
    if (!f || !at) return;
    const pages = f.layout().pages;
    const own = pages[at.page]?.section ?? 0;
    if (own === 0) { this.host.flash('The first section has no section before it to link to.'); return; }
    this.hfChange(() => {
      const sec = sectionsOf(f.t)[own];
      f.ed.update(changeSection(f.t, own, sec.linked ? { hf: sec.hf, linked: false } : { linked: true, firstNumber: undefined, ...firstPageOf(sec.hf) }), 'Link to Previous');
    });
  }

  /** Header ▾ and Footer ▾: ready-made headers and footers, and Edit and Remove. */
  private hfGallery(kind: 'header' | 'footer', x: number, y: number): void {
    const f = this.file;
    if (!f) return;
    const name = kind === 'header' ? 'Header' : 'Footer';
    popupMenu(x, y, [
      ...HF_PRESETS.filter((pr) => pr.kind === kind).map((pr): [string, () => void, boolean, string] => [pr.name, () => this.hfPreset(pr), true, hfPresetPicture(pr)]),
      null,
      [`Edit ${name}`, () => this.editHfHere(kind)],
      [`Remove ${name}`, () => this.hfPreset({ kind, name: `Remove ${name}`, zones: ['', '', ''], number: -1 })],
    ]);
  }

  /** A ready-made header or footer in this section's (every page's, and the first and even pages' of their own when they have them), then typed into. */
  private hfPreset(pr: HfPreset): void {
    const f = this.file;
    if (!f) return;
    const at = f.box?.hf;
    const page = at ? at.page : this.view.pageIndexAt(f.ed.caret().y1);
    if (at) f.endBox();
    const secs = sectionsOf(f.t);
    let index = f.layout().pages[page]?.section ?? 0;
    while (index > 0 && secs[index].linked) index--;
    const hf = secs[index].hf;
    const kind = pr.kind;
    const props = f.t.props ?? {};
    const zones = pr.zones.map((z) => z.replace('{title}', props.title || '[Title]').replace('{author}', props.author || '[Author]')) as [string, string, string];
    const next: HeaderFooter = { ...hf, [kind]: zones };
    // the page number: put in its place, or taken out (from this part; the other keeps its own)
    if (pr.number >= 0) { next.numbers = `${kind}-${['left', 'center', 'right'][pr.number]}` as NumberPlace; if (pr.prefix !== undefined) next.prefix = pr.prefix; }
    else if (hf.numbers.startsWith(kind)) next.numbers = 'none';
    if (next.first) next.first = { ...next.first, [kind]: ['', '', ''] };
    if (next.even) next.even = { ...next.even, [kind]: [...zones].reverse() as [string, string, string] };
    if (next.bodies) {
      const bodies = { ...next.bodies };
      for (const k of HF_KEYS) if (kindOf(k) === kind) delete bodies[k];
      if (Object.keys(bodies).length) next.bodies = bodies; else delete next.bodies;
    }
    f.ed.update(changeSection(f.t, index, { hf: next }), pr.name.startsWith('Remove') ? pr.name : `${kind === 'header' ? 'Header' : 'Footer'}: ${pr.name}`);
    // (Undo then takes back the header put in, not only its opening)
    if ((!pr.name.startsWith('Remove') || at) && this.startHf(Math.min(page, f.layout().pages.length - 1), at && pr.name.startsWith('Remove') ? at.kind : kind) && f.box) f.box.again = true;
  }

  /** Header & Footer > Page Number ▾: where the number goes, its format, and S1, S2…. */
  private hfNumberMenu(x: number, y: number): void {
    const f = this.file;
    if (!f) return;
    const hf = this.section().hf;
    const tick = (on: boolean, label: string) => `${on ? '✓' : '\u2003'} ${label}`;
    const place = (v: NumberPlace) => this.setSection((sec) => ({ hf: { ...sec.hf, numbers: v } }), 'Page Numbers');
    const at = (v: NumberPlace, label: string): [string, () => void] => [tick(hf.numbers === v, label), () => place(v)];
    popupMenu(x, y, [
      at('header-left', 'Top of Page, Left'), at('header-center', 'Top of Page, Center'), at('header-right', 'Top of Page, Right'),
      at('footer-left', 'Bottom of Page, Left'), at('footer-center', 'Bottom of Page, Center'), at('footer-right', 'Bottom of Page, Right'),
      null,
      [tick(hf.prefix === 'S', 'S1, S2… (Supporting Information)'), () => this.run('numbers-s')],
      ['Format Page Numbers…', () => this.run('page-number-format')],
      [tick(false, 'Current Position'), () => this.hfField('page'), !!f.box?.hf],
      null,
      ['Remove Page Numbers', () => place('none'), hf.numbers !== 'none'],
    ]);
  }

  /** Header & Footer > Document Info ▾: the author, title, file name… as fields that keep up to date. */
  private hfInfoMenu(x: number, y: number): void {
    const codes: [FieldCode, string][] = [['author', 'Author'], ['title', 'Document Title'], ['subject', 'Subject'], ['company', 'Company'], ['filename', 'File Name'], ['numpages', 'Number of Pages']];
    popupMenu(x, y, codes.map(([code, label]): [string, () => void] => [label, () => this.hfField(code)]));
  }

  /** A field at the caret (in the header or footer typed into). */
  private hfField(code: FieldCode): void {
    this.insertObject({ kind: 'field', code }, 'Insert Field');
    this.focus();
  }

  /** Header & Footer > Insert Alignment Tab: a tab that lines what follows up at the left, centre or right of the header (adding the tab stop). */
  private async hfAlignTab(): Promise<void> {
    const f = this.file;
    const b = f?.box;
    if (!f || !b?.hf) return;
    const got = await ask('Alignment Tab', [
      { name: 'align', label: 'Alignment', value: 'right', options: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }] },
      { name: 'leader', label: 'Leader', value: 'none', options: [{ value: 'none', label: 'None' }, { value: 'dot', label: '.......' }, { value: 'hyphen', label: '-------' }, { value: 'underscore', label: '______' }] },
    ], { ok: 'Insert' });
    this.focus();
    if (!got || this.file !== f || f.box !== b) return;
    const sec = this.section();
    const W = Math.max(36, sec.page.w - sec.page.left - sec.page.right);
    const pos = got.align === 'left' ? 0 : got.align === 'center' ? W / 2 : W;
    const ed = b.ed;
    const p = paraAt(ed.text, ed.focus);
    const ps = ed.t.paras[p] ?? {};
    const tabs = (ps.tabs ?? []).filter((x) => Math.abs(x.pos - pos) > 0.5);
    const leader = got.leader === 'none' ? undefined : got.leader as TabStop['leader'];
    const stop: TabStop = { pos, kind: got.align === 'left' ? 'left' : got.align === 'center' ? 'center' : 'right', ...(leader ? { leader } : {}) };
    const paras = [...ed.t.paras];
    paras[p] = { ...ps, tabs: [...tabs, stop].sort((a, c) => a.pos - c.pos) };
    // (the tab stop and the tab: one step of Undo)
    ed.together(() => {
      ed.update({ ...ed.t, paras }, 'Alignment Tab');
      ed.type('\t');
    });
  }

  /** Hide white space (a double-click between pages): the pages' top and bottom margins hidden, or shown again, keeping the text under the pointer where it is. */
  private setHideSpace(hide: boolean, clientY?: number): void {
    if (this.view.hideSpace === hide) return;
    const v = this.view;
    const r = v.scroller.getBoundingClientRect();
    const y = clientY ?? r.top + v.scroller.clientHeight / 2;
    const d = v.toDoc(r.left + v.scroller.clientWidth / 2, y);
    for (const x of this.views) x.hideSpace = hide;
    docPagePrefs.whiteSpace = !hide;
    docPagePrefs.changed?.();
    v.sizeSpace();
    // the same text under the pointer
    const s = v.toScreen(d.x, d.y);
    v.scroller.scrollTop += s.y - (y - r.top);
    for (const x of this.views) x.paint();
    v.onMove();
  }

  /** Settings ▸ Preferences: crop marks, and white space between pages. */
  applyPagePrefs(): void {
    for (const x of this.views) { x.cropMarks = docPagePrefs.cropMarks; x.hideSpace = !docPagePrefs.whiteSpace; x.sizeSpace(); x.paint(); }
  }

  /** Layout tab: margins, paper, orientation, columns and page numbers (of the section the caret is in), breaks and line numbers. */
  private layoutCommand(what: string, v: string): boolean {
    const f = this.file!;
    const sec = this.pageSection();
    const pg = sec.page;
    const page = (p: Partial<PageSetup>) => {
      const why = pageRefusal(pg, { ...pg, ...p });
      if (why) this.host.flash(why, 6000);
      else this.setSection({ page: { ...pg, ...p } }, 'Page Setup', sec.index);
    };
    const land = pg.w > pg.h;
    if (what === 'margins') {
      const m: Record<string, [number, number]> = { normal: [1, 1], narrow: [0.5, 0.5], moderate: [1, 0.75], wide: [1, 2] };
      if (!m[v]) return false;
      page({ top: m[v][0] * INCH, bottom: m[v][0] * INCH, left: m[v][1] * INCH, right: m[v][1] * INCH });
    } else if (what === 'paper') {
      const size = v === 'a4' ? A4 : v === 'letter' ? LETTER : null;
      if (!size) return false;
      page(land ? { w: size.h, h: size.w } : { ...size });
    } else if (what === 'orient') {
      if ((v === 'landscape') !== land) page({ w: pg.h, h: pg.w });
    } else if (what === 'columns') {
      if (v === 'more') { this.panel.open('page', this.ribbonAnchor('#doc-columns'), 'pg-cols'); return true; }
      const n = Number(v);
      if (!(n >= 1 && n <= 4)) return false;
      page({ cols: n > 1 ? n : undefined });
    } else if (what === 'numbers') {
      this.setSection((now) => ({ hf: { ...now.hf, numbers: v as NumberPlace } }), 'Page Numbers');
    } else if (what === 'breaks') {
      if (v === 'page' || v === 'column') this.pageBreak(v === 'column');
      else if (v in BREAK_NAMES) this.sectionBreak(v as BreakKind);
      else if (v !== '') return false;
      this.updateRibbon();
    } else if (what === 'linenums') {
      const L = sec.lines;
      if (v === 'none') this.setSection({ lines: undefined }, 'Line Numbers', sec.index);
      else if (v === 'continuous' || v === 'page' || v === 'section') this.setSection({ lines: { start: 1, countBy: 1, ...L, restart: v } }, 'Line Numbers', sec.index);
      else if (v === 'suppress') {
        const [a, b] = f.ed.wholeSelected();
        const off = !fitParas(f.t.paras, paraCount(f.ed.text))[a]?.noLineNumbers;
        f.ed.setParas(a, b, { noLineNumbers: off || undefined }, 'spacing');
        this.updateRibbon();
      } else if (v === 'options') { void this.lineNumberOptions(); return true; }
      else return false;
    } else if (what === 'hyphen') {
      if (v === 'none' || v === 'auto') f.ed.update({ ...f.t, hyphen: { ...f.t.hyphen, auto: v === 'auto' } } as DocText, 'Hyphenation');
      else if (v === 'para') {
        const [a, b] = f.ed.wholeSelected();
        const off = !fitParas(f.t.paras, paraCount(f.ed.text))[a]?.noHyphen;
        f.ed.setParas(a, b, { noHyphen: off || undefined }, 'Hyphenation');
        this.updateRibbon();
      } else if (v === 'options') { void this.hyphenOptions(); return true; }
      else return false;
      this.updateRibbon();
    } else return false;
    return true;
  }

  /**
   * A picture (a logo or crest) in the header or footer of the section the caret is in, at its
   * left, centre or right: the header becomes Word's paragraphs (its text and page number kept),
   * with the picture at the start of that part.
   */
  private async headerPicture(): Promise<void> {
    const f = this.file;
    if (!f) return;
    const sec = this.section();
    const hf = sec.hf;
    const got = await ask('Picture in Header or Footer', [
      { name: 'where', label: 'Put it in the', value: 'header', options: [{ value: 'header', label: 'Header' }, { value: 'footer', label: 'Footer' }] },
      { name: 'which', label: 'On', value: '', options: [{ value: '', label: hf.oddEven ? 'Odd pages' : 'Every page' }, ...(hf.firstPage ? [{ value: 'first', label: 'The first page' }] : []), ...(hf.oddEven ? [{ value: 'even', label: 'Even pages' }] : [])] },
      { name: 'zone', label: 'At the', value: '0', options: [{ value: '0', label: 'Left' }, { value: '1', label: 'Center' }, { value: '2', label: 'Right' }] },
      { name: 'height', label: 'Height', value: inchesShown(0.5), unit: lengthUnit() },
    ], { ok: 'Choose Picture…', note: 'For this section. Saved as a picture in Word\'s header or footer. Plain Text (in the Header and Footer settings) removes it again.' });
    this.focus();
    if (!got || this.file !== f) return;
    const pic = await this.host.pickPicture();
    if (!pic || this.file !== f) return;
    const px = imageSize(pic.bytes, pic.mime) ?? { w: 400, h: 300 };
    const h = Math.max(6, parseLength(got.height, lengthUnit()) ?? 36);
    const w = (h * px.w) / Math.max(1, px.h);
    const kind = got.where === 'footer' ? 'footer' : 'header';
    const key = (got.which ? `${got.which}${kind === 'header' ? 'Header' : 'Footer'}` : kind) as HfKey;
    const objects = { ...f.t.objects };
    let next = nextObjectId(f.t);
    const pid = next++;
    objects[pid] = { kind: 'picture', src: dataUrl(pic.bytes, pic.mime), w, h, px };
    const look = plainLook(f.t, hf);
    let body = hf.bodies?.[key];
    if (!body) {
      const W = Math.max(36, sec.page.w - sec.page.left - sec.page.right);
      body = zonesAsBody(f.t, hf, key, W, () => { const id = next++; objects[id] = { kind: 'field', code: 'page' }; return id; });
    }
    body = insertInZone(body, Number(got.zone) || 0, { ...look, obj: pid, text: OBJECT_CHAR });
    f.ed.update(changeSection({ ...f.t, objects }, sec.index, { hf: { ...hf, bodies: { ...hf.bodies, [key]: body } } }), 'Header Picture');
    this.updateRibbon();
  }

  /** Header and footer > Plain Text: the section's headers and footers back to their plain text (pictures, tables and formatting taken out). */
  private headerPlain(): void {
    const f = this.file;
    if (!f) return;
    const sec = this.section();
    if (!sec.hf.bodies) { this.host.flash('This section\'s header and footer are plain text already.'); return; }
    // (the text typed into each is kept: only pictures, tables and formatting are taken out)
    const hf = plainHf(sec.hf, f.t, Math.max(36, sec.page.w - sec.page.left - sec.page.right));
    if (!hf) { this.host.flash('The header and footer were left as they are: as plain text (one line of left, center and right text) they would lose a second line, text after the page number, a second page number, a page number on the first or even pages in another place than on the others, or a field that changes (a date or time, the number of pages, a page reference, Above or Below, Bookmark Text, File Name, or another Word field such as a running title). Take those out first, or type the text in their place.', 9000); return; }
    // (a title, author or the like is now only its text: said, as it no longer follows the properties)
    // (not one deleted with Track Changes on, nor the day the document was made, which never changed)
    const was = f.t;
    // (nor one in a table, which is taken out whole)
    const lost = Object.values(sec.hf.bodies).some((b) => b?.runs.some((r) => {
      const o = r.obj !== undefined ? was.objects[r.obj] : undefined;
      return o?.kind === 'field' && !['page', 'hidden', 'createdate'].includes(o.code) && parseRev(r.rev ?? '')?.kind !== 'del';
    }));
    this.setSection({ hf }, 'Plain Header and Footer');
    if (lost && f.t !== was) this.host.flash('Document property fields in the header and footer (such as the title or author) are now plain text and no longer update.', 6000);
  }

  /** Layout > Hyphenation > Hyphenation Options: on or off, the hyphenation zone, how many hyphens in a row, and words in capitals. */
  private async hyphenOptions(): Promise<void> {
    const f = this.file;
    if (!f) return;
    const h = f.t.hyphen ?? { auto: false };
    const got = await ask('Hyphenation', [
      { name: 'auto', label: 'Automatically hyphenate the document', value: String(!!h.auto), type: 'checkbox' },
      { name: 'caps', label: 'Hyphenate words in CAPS', value: String(h.caps !== false), type: 'checkbox' },
      { name: 'zone', label: 'Hyphenation zone', value: showLength(h.zone ?? DEFAULT_ZONE, lengthUnit()), unit: lengthUnit(), placeholder: inchesText(0.25) },
      { name: 'limit', label: 'Limit consecutive hyphens to', value: h.limit ? String(h.limit) : 'No limit', suggestions: ['No limit', '1', '2', '3', '4'] },
    ], { ok: 'Apply', note: 'Words are hyphenated only at valid US English break points, and only when the gap at line end would exceed the hyphenation zone. Words with digits, formulas and words under 5 letters are never hyphenated. Saved as Word hyphenation settings.' });
    this.focus();
    if (!got || this.file !== f) return;
    // (left as shown, it keeps its exact length: what is shown is rounded)
    const zone = got.zone.trim() === showLength(h.zone ?? DEFAULT_ZONE, lengthUnit()) ? h.zone ?? DEFAULT_ZONE : parseLength(got.zone, lengthUnit());
    const limit = Number.parseInt(got.limit, 10);
    f.ed.update({ ...f.t, hyphen: { auto: got.auto === 'true', ...(zone !== null && zone >= 0 ? { zone } : {}), ...(limit > 0 ? { limit } : {}), ...(got.caps === 'true' ? {} : { caps: false }) } } as DocText, 'Hyphenation');
    this.updateRibbon();
  }

  /**
   * A section break at the caret: what follows starts a new section (on a new page, the next
   * even or odd page, or the same page), with this section's page setup and line numbers, its
   * header and footer linked to this one's and its page numbers carrying on, as in Word.
   */
  private sectionBreak(kind: BreakKind): void {
    const ed = this.ed;
    const s = this.section();
    // (the new paragraph and its break: one step of Undo)
    let made = false;
    ed.together(() => {
      ed.enter(false);
      const p = paraAt(ed.text, ed.focus);
      made = ed.setParas(p, p, { section: newBreak(s, kind), pageBreak: undefined, colBreak: undefined }, 'break');
    });
    if (!made) return;
    this.host.flash(`Section break (${BREAK_NAMES[kind]}): the text after it is section ${s.index + 2}, with its own page setup, header and footer, and page and line numbers.`);
  }

  /** Line Numbers > Line Numbering Options: where they start, every how many, how far from the text, and when they start again. */
  private async lineNumberOptions(): Promise<void> {
    const f = this.file!;
    const sec = this.pageSection();
    const L = sec.lines;
    const got = await ask('Line Numbers', [
      { name: 'on', label: 'Add line numbering', type: 'checkbox', value: 'true' },
      { name: 'start', label: 'Start at', type: 'number', value: String(L?.start ?? 1) },
      { name: 'countBy', label: 'Count by', type: 'number', value: String(L?.countBy ?? 1), help: 'Show every nth number (5: 5, 10, 15…); every line is still counted' },
      { name: 'distance', label: 'From text', value: L?.distance !== undefined ? showLength(L.distance, lengthUnit()) : '', placeholder: `Auto (${inchesText(0.25)})`, unit: lengthUnit() },
      { name: 'restart', label: 'Numbering', value: L?.restart ?? 'page', options: [
        { value: 'page', label: 'Restart each page' }, { value: 'section', label: 'Restart each section' }, { value: 'continuous', label: 'Continuous' },
      ] },
    ], { ok: 'Apply', note: sectionsOf(f.t).length > 1 ? `For section ${sec.index + 1} (the one the cursor is in). Turn them off for a paragraph with Line Numbers ▸ Suppress for Current Paragraph.` : 'Numbers down the left margin, as journals ask for in manuscripts under review. Turn them off for a paragraph with Line Numbers ▸ Suppress for Current Paragraph.' });
    this.focus();
    if (!got || this.file !== f) return;
    if (got.on !== 'true') { this.setSection({ lines: undefined }, 'Line Numbers', sec.index); return; }
    const num = (v: string, d: number, min: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min ? n : d; };
    const dist = !got.distance.trim() ? null : L?.distance !== undefined && got.distance.trim() === showLength(L.distance, lengthUnit()) ? L.distance : parseLength(got.distance, lengthUnit());
    const lines: LineNumbers = { start: num(got.start, 1, 0), countBy: num(got.countBy, 1, 1), restart: got.restart as LineNumbers['restart'] };
    if (dist !== null && dist >= 0) lines.distance = dist;
    this.setSection({ lines }, 'Line Numbers', sec.index);
  }

  /** Insert > Page Number > Format: 1, 2, 3 or i, ii, iii, and where this section's numbering starts. */
  private async pageNumberFormat(): Promise<void> {
    const f = this.file!;
    const sec = this.pageSection();
    const FORMATS: PageNumFormat[] = ['decimal', 'lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter'];
    const first = sec.index === 0;
    const got = await ask('Page Number Format', [
      { name: 'format', label: 'Number format', value: sec.format, options: FORMATS.map((v) => ({ value: v, label: [1, 2, 3].map((n) => pageNumText(n, v)).join(', ') })) },
      ...(first ? [] : [{ name: 'cont', label: 'Continue from previous section', type: 'checkbox' as const, value: String(sec.restart === undefined) }]),
      { name: 'start', label: first ? 'Start at' : 'Or start at', type: 'number', value: String(sec.restart ?? 1) },
    ], { ok: 'Apply', note: first ? (sectionsOf(f.t).length > 1 ? 'For the first section. Front matter is often numbered i, ii, iii, with a section break (Layout ▸ Breaks) before the text, numbered 1, 2, 3 from its first page.' : 'Front matter is often numbered i, ii, iii: put a section break (Layout ▸ Breaks ▸ Next Page) before the text and number that section 1, 2, 3 from its first page.') : `For section ${sec.index + 1} (the one the cursor is in).` });
    this.focus();
    if (!got || this.file !== f) return;
    const n = Math.round(Number(got.start));
    const start = Number.isFinite(n) ? n : 1;
    this.setSection({ format: got.format as PageNumFormat, restart: first || got.cont !== 'true' ? start : undefined }, 'Page Numbers', sec.index);
  }

  /** Ctrl+Enter: what follows the caret starts a new page. */
  private pageBreak(column = false): void {
    const ed = this.ed;
    ed.together(() => {
      ed.enter(false);
      const p = paraAt(ed.text, ed.focus);
      ed.setParas(p, p, column ? { colBreak: true } : { pageBreak: true }, 'break');
    });
  }

  private drawNew(): void {
    const f = this.file!;
    if (this.drawNewInPlace()) return;
    const spot = this.cellSpot();
    this.host.editDrawing(null, 'New structure', (c) => {
      if (this.file === f) this.backToCell(spot);
      if (!c || this.file !== f) { this.focus(); return; }
      this.insertObject({ kind: 'drawing', contents: c }, 'Insert Structure');
      this.focus();
    });
  }

  /**
   * Insert > Structure, drawn in place on the page: room for it at the caret (2 × 1.25 in), the drawing
   * tools over it, and on Done a plain structure sized to what was drawn. Cancel, or Done with nothing
   * drawn, leaves the document as if nothing had been inserted (no Undo step). False when it can't be
   * drawn in place here (a table cell, reading view, no pages): the pop-out editor draws it instead.
   */
  private drawNewInPlace(): boolean {
    const f = this.file!;
    if (!this.host.editInPlace || f.box || this.reading || (this.view.kind !== 'print' && this.view.kind !== 'web')) return false;
    const ed = f.ed;
    const empty: Contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const id = this.insertObject({ kind: 'drawing', contents: empty, frame: { x: 0, y: 0, w: 2 * INCH, h: 1.25 * INCH } }, 'Insert Structure');
    // (turned away by a protected document, which says so: nothing to draw, and the last step of Undo isn't this one's)
    if (!usedObjects(f.t).has(id)) return true;
    const step = ed.lastStep as { t: DocText; anchor: number; focus: number } | undefined;
    this.redraw();
    const forget = () => {
      // the room for it taken out again, as if it had never been put in
      if (!step || ed.lastStep !== step) return;
      ed.update(step.t, null, step.anchor, step.focus);
      ed.dropStep(step, () => true);
    };
    const place = this.placeFor(id, () => {}, true);
    if (!place) { forget(); return false; }
    this.host.editInPlace(empty, place, (c) => {
      this.inPlace = null;
      if (this.file !== f) return;
      const cur = f.t.objects[id];
      if (!c || emptyContents(c) || cur?.kind !== 'drawing') { forget(); this.redraw(); this.focus(); return; }
      const { frame: _room, ...plain } = cur;
      // part of the insert's Undo step, so one Undo takes the structure out
      ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { ...plain, contents: c } } } as DocText, ed.lastStep === step ? null : 'Insert Structure');
      this.focus();
    });
    return true;
  }

  private async fromName(): Promise<void> {
    const f = this.file!;
    const spot = this.cellSpot();
    const got = await askStructureFromName({
      toStructure: (t, st) => this.host.toStructure(t, st), style: f.t.drawingStyle, flash: (m, ms) => this.host.flash(m, ms),
      ok: 'Insert', where: 'The structure is inserted at the cursor.',
      closed: () => { this.focus(); return this.file === f; },
    });
    if (!got || this.file !== f) return;
    this.backToCell(spot);
    const id = this.insertObject({ kind: 'drawing', contents: got.contents }, 'Insert Structure');
    // (nothing said about a structure that did not go in: a protected document says so itself)
    if (got.notes.length && usedObjects(f.t).has(id)) this.host.flash(got.notes.join(' '), 8000);
  }

  private async insertPicture(): Promise<void> {
    const f = this.file!;
    const spot = this.cellSpot();
    const pic = await this.host.pickPicture();
    if (!pic || this.file !== f) return;
    this.backToCell(spot);
    // pictures come in at 96 pixels to the inch, as in Word
    this.dropPicture(pic.bytes, pic.mime);
  }

  /**
   * Insert > Document > Object: another program's file kept whole in the document, shown as its contents
   * (a workbook's cells, a PDF's first page, a picture) or as an icon. Double-clicking it opens
   * the file in its program, and saving it there changes it here; Word does the same with it.
   */
  private async insertEmbedded(): Promise<void> {
    const f = this.file!;
    if (!this.host.pickObjectFile || !this.host.objectPicture) { this.host.flash('Inserting objects requires the desktop app.'); return; }
    const spot = this.cellSpot();
    const file = await this.host.pickObjectFile();
    this.focus();
    if (!file || this.file !== f) return;
    const shows = showsContents(file.name, file.bytes);
    const got = await ask('Insert Object', [{ name: 'icon', label: 'Display as icon', type: 'checkbox', value: String(!shows) }], {
      ok: 'Insert',
      note: `${file.name} is embedded in the document, shown as ${shows ? 'its contents' : 'an icon'}. Double-click it to open it in its associated program (Windows app): changes saved there update here. Word opens it the same way.`,
    });
    this.focus();
    if (!got || this.file !== f) return;
    const icon = got.icon === 'true';
    const pic = await this.host.objectPicture(file.name, file.bytes, icon);
    if (this.file !== f) return;
    this.backToCell(spot);
    this.insertObject({ kind: 'picture', src: pic.src, w: pic.w, h: pic.h, ...(pic.px ? { px: pic.px } : {}), embed: embedFile(file.name, file.bytes, icon) }, 'Insert Object');
    this.focus();
  }

  /**
   * An object changed (`next` in its place), as a step of Undo of its own, also while the table
   * cell, text box or note it is in is typed into (`label` null: part of the step before). False
   * when a protected document refuses it.
   */
  private putObject(id: number, next: DocObject, label: string | null): boolean {
    const f = this.file;
    if (!f) return false;
    const changed = (): DocText => ({ ...f.t, objects: { ...f.t.objects, [id]: next } } as DocText);
    // (all that was typed there undone: its step, which changes nothing, goes first)
    const b = f.box;
    if (label !== null && b && !b.hf && b.recorded && b.ed.t === b.start && f.ed.allows(changed())) { f.ed.turnedAway = false; this.typingAgain(); }
    if (!f.ed.update(changed(), label)) return false;
    if (label !== null) this.typingAgain();
    return true;
  }

  /**
   * Make Editable: the picked picture of a structure read and made a structure in its place,
   * matching the picture's look or in the document's style (remembered for the button). With a
   * structure made this way picked, the other style is drawn from the picture kept, unread.
   */
  private async makeEditable(choice: StyleChoice): Promise<void> {
    const f = this.file;
    const id = this.pickedObject();
    const o = id !== null ? f?.t.objects[id] : undefined;
    if (!f || id === null || !o) { this.host.flash('Click a picture of a structure first.'); return; }
    setLastEditStyle(choice);
    if (o.kind === 'drawing' && o.fromPicture) {
      if (o.fromPicture.style === choice) return;
      const next = await restyle(o, choice, f.t.drawingStyle);
      if (!next || this.file !== f || f.t.objects[id] !== o) return;
      this.putObject(id, next, choice === 'match' ? 'Match Original Style' : 'Use Default Style');
      this.focus();
      return;
    }
    if (!canMakeEditable(o)) { this.host.flash(o.kind === 'drawing' ? 'This is already a structure you can edit.' : 'Click a picture of a structure first.'); return; }
    const reader = this.host.structureReader;
    if (!reader) { this.host.flash('Reading structures requires the desktop app.'); return; }
    // (a reader that fails says so, rather than leaving the command silently undone)
    const made = await makeEditablePicture(reader, o, choice, f.t.drawingStyle).catch(() => { this.host.flash('This picture couldn\'t be read.'); return null; });
    this.focus();
    // the document or the picture changed while it was read: leave it as it is now
    if (!made || this.file !== f || f.t.objects[id] !== o) return;
    this.putMade(id, made, true, choice);
  }

  /** The structure made from a picture put in the picture's place (one step to undo); `keep` keeps the picture with it. */
  private putMade(id: number, made: Made, keep: boolean, choice: StyleChoice): void {
    const f = this.file;
    if (!f) return;
    const drawing = keep ? made.drawing : (({ fromPicture: _fp, ...rest }) => rest)(made.drawing);
    if (!this.putObject(id, drawing, 'Make Editable')) return;
    // anything doubtful: the original shown beside it straight away, to check
    this.closeCompare();
    if (keep && made.problems.length) this.openCompare(id, made.problems);
    const look = made.drawing.fromPicture?.look;
    const how = choice === 'default' ? 'in the document\'s style' : look?.preset ? `in ${look.preset}` : `to match the picture (bonds ${look ? look.bondLength.toFixed(1) : '?'} pt)`;
    const back = keep ? ' Revert to Picture restores the original picture.' : '';
    this.host.flash(made.problems.length ? `Made editable ${how}. Check it against the original: ${made.problems.join(' ')}` : `Made editable ${how}.${back}`, made.problems.length ? 10000 : 5000);
    this.redraw();
    this.focus();
  }

  /** Make Editable…: the picture read first, and the structure shown in a window, in the style chosen, before it goes in. */
  private makeEditableWindow(): void {
    const f = this.file;
    const id = this.pickedObject();
    const o = id !== null ? f?.t.objects[id] : undefined;
    if (!f || id === null || !canMakeEditable(o)) { this.host.flash('Click a picture of a structure first.'); return; }
    const reader = this.host.structureReader;
    if (!reader) { this.host.flash('Reading structures requires the desktop app.'); return; }
    const ds = f.t.drawingStyle;
    openMakeEditableWindow({
      reading: readPicture(reader, o, ds).then((r) => (r ? (choice: StyleChoice) => madeFrom(o, r, choice, ds) : null), () => null),
      style: ds,
      initial: lastEditStyle(),
      apply: (made, keep, choice) => {
        setLastEditStyle(choice);
        // the document or the picture changed while the window was open: leave it as it is now
        if (this.file !== f || f.t.objects[id] !== o) { this.host.flash('The picture changed while it was being read, so no changes were applied.'); return; }
        this.putMade(id, made, keep, choice);
      },
    });
  }

  /** Make Editable ▾: the style the button uses (or the structure's, for one made already), and going back. */
  private makeEditableMenu(x: number, y: number): void {
    const id = this.pickedObject();
    const o = id !== null ? this.file?.t.objects[id] : undefined;
    const made = o?.kind === 'drawing' && o.fromPicture ? o.fromPicture : null;
    const now = made ? made.style : lastEditStyle();
    const tick = (on: boolean) => (on ? '✓' : '');
    const go = (cmd: string) => () => { this.run(cmd); };
    popupMenu(x, y, made ? [
      ['Match Original Style', go('make-editable-match'), true, tick(now === 'match')],
      ['Use Default Style', go('make-editable-default'), true, tick(now === 'default')],
      null,
      ['Compare with Original', go('compare-original'), true, tick(this.compareCard?.id === id)],
      ['Revert to Picture', go('revert-to-picture'), true, ''],
    ] : [
      ['Match Original Style', go('make-editable-match'), true, tick(now === 'match')],
      ['Use Default Style', go('make-editable-default'), true, tick(now === 'default')],
      null,
      // the window that shows the structure before it goes in
      ['Compare…', go('make-editable-window'), canMakeEditable(o), ''],
    ]);
  }

  /** Compare with Original: the picture the picked structure was made from and the structure, side by side in a card beside it (again to close it). */
  private compareOriginal(): void {
    const id = this.pickedObject();
    const o = id !== null ? this.file?.t.objects[id] : undefined;
    if (id === null || o?.kind !== 'drawing' || !o.fromPicture) { this.host.flash('Click a structure made from a picture first.'); return; }
    if (this.compareCard?.id === id) this.closeCompare();
    else this.openCompare(id, []);
  }

  /** The Compare with Original card open beside a structure, if any. */
  private compareCard: CompareCard | null = null;

  private openCompare(id: number, problems: string[]): void {
    this.closeCompare();
    const f = this.file;
    const o = f?.t.objects[id];
    if (!f || o?.kind !== 'drawing' || !o.fromPicture) return;
    const card: CompareCard = new CompareCard(id, o.contents, o.fromPicture, f.t.drawingStyle, problems, {
      where: () => {
        if (this.file !== f || !this.view.scroller.isConnected || !this.view.scroller.offsetParent) return null;
        if (f.t.objects[id] !== o) {
          // changed (another style, undone): shown afresh, or gone with it
          queueMicrotask(() => {
            if (this.compareCard !== card) return;
            const now = f.t.objects[id];
            if (this.file === f && now?.kind === 'drawing' && now.fromPicture && this.pickedObject() === id) this.openCompare(id, problems);
            else this.closeCompare();
          });
          return null;
        }
        const at = f.layout().objects.find((x) => x.id === id);
        if (!at) return null;
        const r = this.view.scroller.getBoundingClientRect();
        const a = this.view.toScreen(at.x, at.y), b = this.view.toScreen(at.x + at.w, at.y + at.h);
        const box = new DOMRect(r.left + a.x, r.top + a.y, b.x - a.x, b.y - a.y);
        // scrolled out of the view
        if (box.bottom < r.top || box.top > r.bottom || box.right < r.left || box.left > r.right) return null;
        return box;
      },
      revert: () => { if (this.file === f && f.t.objects[id] === o) this.revertToPicture(id); },
      edit: () => { if (this.file === f && f.t.objects[id] === o) this.editFigure(id); },
      convert: () => { if (this.file === f && f.t.objects[id] === o && this.pickedObject() === id) this.convertToFigure(); },
      closed: () => { if (this.compareCard === card) this.compareCard = null; this.focus(); },
    });
    this.compareCard = card;
  }

  private closeCompare(): void {
    const c = this.compareCard;
    this.compareCard = null;
    c?.close();
  }

  /**
   * Convert to Figure: the picked picture (or the picture a structure was made from) replaced by
   * an empty figure of its size in its place, opened to draw in, the picture beside it to copy or
   * trace. A window asks the style first: the picture's, measured from it, or the document's.
   */
  private convertToFigure(): void {
    const f = this.file;
    const id = this.pickedObject();
    const o = id !== null ? f?.t.objects[id] : undefined;
    const pic = keptPicture(o);
    if (!f || id === null || !o || !pic) { this.host.flash('Click a picture first: Convert to Figure puts an empty figure of its size in its place, to draw in.'); return; }
    if (isConvertedFigure(o)) { this.editFigure(id); return; }
    const ds = f.t.drawingStyle;
    // its size on the page: the picture's as shown (a structure made from it may be another size)
    const at = f.layout().objects.find((x) => x.id === id);
    const pg = f.t.page;
    const size = o.kind === 'picture' && at ? { w: at.w, h: at.h } : shownSize({ w: pic.w, h: pic.h }, pic.scale ?? 1, pg.w - pg.left - pg.right);
    const known = o.kind === 'drawing' && o.fromPicture?.look ? Promise.resolve({ look: o.fromPicture.look, from: 'read' as const }) : measurePicture(this.host.structureReader ?? null, pic, ds);
    openConvertFigureWindow({
      measuring: known,
      style: ds,
      initial: lastEditStyle(),
      apply: (choice, look, chosen) => {
        if (this.file !== f || f.t.objects[id] !== o) { this.host.flash('The picture changed while the dialog was open, so no changes were applied.'); return; }
        if (chosen) setLastEditStyle(choice);
        // (a rotated one aligned on the page keeps its place: the alignment would be of the larger area)
        const fl = pic.rot && pic.float ? unaligned(pic.float, boxWidth(pic, size.w), this.objectPage(id)) : pic.float;
        const fig = figureFor(pic, size, choice, look, fl, pg.w - pg.left - pg.right);
        this.closeCompare();
        if (!this.putObject(id, fig, 'Convert to Figure')) return;
        this.redraw();
        this.editFigure(id);
      },
    });
  }

  /** The tracing settings of the structure being drawn in place, or else the one picked. */
  private traceNow(): TraceLook | null {
    const id = this.traceId();
    const o = id !== null ? this.file?.t.objects[id] : undefined;
    return o?.kind === 'drawing' && o.fromPicture ? traceOf(o.fromPicture) : null;
  }

  /** The structure whose picture is traced: the one drawn in place, or else the one picked. */
  private traceId(): number | null {
    const id = this.inPlace ? this.inPlace.id : this.pickedObject();
    const o = id !== null ? this.file?.t.objects[id] : undefined;
    return o?.kind === 'drawing' && o.fromPicture ? id : null;
  }

  /** Tracing turned on or off, or shown otherwise: kept with the structure (its own step of Undo). */
  setTrace(patch: Partial<TraceLook>, which: number | null = null): void {
    const f = this.file;
    const id = which ?? this.traceId();
    const o = id !== null ? f?.t.objects[id] : undefined;
    if (!f || id === null || o?.kind !== 'drawing' || !o.fromPicture) { this.host.flash('Tracing is for a figure converted from a picture, or a structure made from one.'); return; }
    const trace = { ...traceOf(o.fromPicture), ...patch };
    this.putObject(id, { ...o, fromPicture: { ...o.fromPicture, trace } }, trace.on !== traceOf(o.fromPicture).on ? (trace.on ? 'Trace On' : 'Trace Off') : 'Tracing Style');
    this.views.forEach((v) => v.redraw());
    this.comments.update();
    this.updateRibbon();
  }

  /** Where a structure is down the pages (the document's points), and page points to its drawing point; null when it isn't laid out. */
  private placeOnPage(id: number): { y: number; pageK: number } | null {
    const f = this.file;
    const o = f?.t.objects[id];
    const at = f?.layout().objects.find((x) => x.id === id);
    if (!f || o?.kind !== 'drawing' || !at || at.w <= 0) return null;
    const box = o.frame ? { x1: o.frame.x, x2: o.frame.x + o.frame.w } : figures.record(o.contents, f.t.drawingStyle).pic?.box;
    if (!box || box.x2 <= box.x1) return null;
    return { y: at.y, pageK: at.w / (box.x2 - box.x1) };
  }

  /** ⋯ on an original picture's card: Revert to Picture, and Review ▸ Original Pictures. */
  private originalPictureMenu(id: number, x: number, y: number): void {
    const tick = (on: boolean) => (on ? '✓' : '');
    const set = (v: 'all' | 'editing' | 'none') => () => this.setOriginalPictures(v);
    popupMenu(x, y, [
      ['Revert to Picture', () => { if (this.inPlace) { this.host.flash('Press Apply (or Cancel) first, then Revert to Picture.'); return; } this.pickById(id); this.revertToPicture(id); }, !this.inPlace, ''],
      null,
      ['Show All', set('all'), true, tick(this.originalPictures === 'all')],
      ['Show When Editing', set('editing'), true, tick(this.originalPictures === 'editing')],
      ['Hide All', set('none'), true, tick(this.originalPictures === 'none')],
    ]);
  }

  /** Pick a structure in the text or in a table cell, whatever is being typed into. */
  private pickById(id: number): void {
    const f = this.file;
    if (!f || this.pickedObject() === id) return;
    this.stopBox();
    const at = objectOffsets(f.t.runs).get(id);
    if (at !== undefined) f.ed.select(at, at + 1); else this.goToObject(id);
  }

  private setOriginalPictures(v: 'all' | 'editing' | 'none'): void {
    this.originalPictures = v;
    try { localStorage.setItem(ORIGINAL_PICTURES_KEY, v); } catch { /* not kept */ }
    this.views.forEach((w) => w.redraw());
    this.comments.update();
  }

  /** Each window's redraw, made once, so a picture still loading redraws each window once when it has loaded. */
  private redraws = new WeakMap<DocView, () => void>();
  private redrawOf(v: DocView): () => void {
    let f = this.redraws.get(v);
    if (!f) { f = () => v.redraw(); this.redraws.set(v, f); }
    return f;
  }

  /** The picture a structure is drawn from, faintly where it was, while it is drawn with Trace on (ctx in the drawing's points, `px` pixels to the point). */
  private paintTrace(ctx: CanvasRenderingContext2D, id: number, px: number, again: () => void): void {
    const o = this.file?.t.objects[id];
    const fp = o?.kind === 'drawing' ? o.fromPicture : undefined;
    if (!fp || this.originalPictures === 'none') return;
    const look = traceOf(fp);
    if (!look.on) return;
    const k = px * (window.devicePixelRatio || 1);
    const img = traceImage(fp.picture.src, fp.picture.crop, look, fp.at.w * k, fp.at.h * k, again);
    if (!img) return;
    // turned and flipped as the picture was shown, about its middle, as the structures were (turnedLike)
    const pic = fp.picture;
    if (!pic.rot && !pic.flipH && !pic.flipV) { ctx.drawImage(img, fp.at.x, fp.at.y, fp.at.w, fp.at.h); return; }
    ctx.save();
    ctx.translate(fp.at.x + fp.at.w / 2, fp.at.y + fp.at.h / 2);
    ctx.rotate(((pic.rot ?? 0) * Math.PI) / 180);
    ctx.scale(pic.flipH ? -1 : 1, pic.flipV ? -1 : 1);
    ctx.drawImage(img, -fp.at.w / 2, -fp.at.h / 2, fp.at.w, fp.at.h);
    ctx.restore();
  }

  /** Review > Original Pictures: the pictures kept with figures shown beside them always, only while the figure is drawn in, or never. */
  originalPictures: 'all' | 'editing' | 'none' = savedOriginalPictures();

  private originalPicturesMenu(x: number, y: number): void {
    const tick = (on: boolean) => (on ? '✓' : '');
    const set = (v: 'all' | 'editing' | 'none') => () => { this.setOriginalPictures(v); this.focus(); };
    popupMenu(x, y, [
      ['Show All', set('all'), true, tick(this.originalPictures === 'all')],
      ['Show When Editing', set('editing'), true, tick(this.originalPictures === 'editing')],
      ['Hide All', set('none'), true, tick(this.originalPictures === 'none')],
    ]);
  }

  /** Revert to Picture: a structure made from a picture (the one picked, or `id`) back to that picture, as it was. */
  private revertToPicture(id = this.pickedObject()): void {
    const f = this.file;
    const o = id !== null ? f?.t.objects[id] : undefined;
    if (!f || id === null || o?.kind !== 'drawing' || !o.fromPicture) { this.host.flash('Click a structure made from a picture first.'); return; }
    const back = pictureBack(o);
    if (!back) return;
    this.putObject(id, back, 'Revert to Picture');
    this.focus();
  }

  /** Paste as Object: another program's object on the clipboard (cells copied in Excel), kept whole as Word's Paste Special keeps it. */
  private async pasteObject(): Promise<void> {
    const f = this.file!;
    if (!this.host.clipboardObject) { this.host.flash('Pasting objects from other programs needs the Windows app.'); return; }
    const spot = this.cellSpot();
    const got = await this.host.clipboardObject();
    if (this.file !== f) return;
    if (!got) { this.host.flash('There is no object on the clipboard: copy cells in Excel (or an object in another program) first.'); return; }
    this.backToCell(spot);
    let pic: ObjectPicture | null = null;
    if (got.picture) {
      const px = imageSize(got.picture.bytes, got.picture.mime);
      if (px) pic = { src: dataUrl(got.picture.bytes, got.picture.mime), w: px.w * 0.75, h: px.h * 0.75, ...(got.picture.mime === 'image/x-emf' || got.picture.mime === 'image/svg+xml' ? {} : { px }) };
    }
    if (!pic) {
      const inside = fileInside(got.embed);
      pic = this.host.objectPicture && inside ? await this.host.objectPicture(inside.name, inside.bytes, false) : null;
    }
    if (!pic || this.file !== f) { this.host.flash('The object came with no picture to show.'); return; }
    this.insertObject({ kind: 'picture', src: pic.src, w: pic.w, h: pic.h, ...(pic.px ? { px: pic.px } : {}), embed: got.embed }, 'Paste Object');
    this.focus();
  }

  /**
   * Open an embedded object's file in its program. Each time it is saved there the object takes
   * the new file and, unless it shows as an icon, a new picture of it.
   */
  private async openEmbedded(id: number): Promise<void> {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'picture' || !o.embed) return;
    if (isChemDraw(o.embed) && this.chemdrawToDrawing(id)) { this.editFigure(id); return; }
    const file = fileInside(o.embed);
    if (!file) { this.host.flash(`This ${objectKind(o.embed)} cannot be opened here; it is preserved unchanged and opens in Word.`, 8000); return; }
    if (!this.host.openObjectFile) { this.host.flash('Opening objects in their associated programs requires the desktop app.'); return; }
    // (what the object has held since this file was opened from it: undo frees its number, and another attachment can
    // take it, which this file must not be saved into)
    const held = new Set([heldKey(o.embed)]);
    const err = await this.host.openObjectFile(file, (bytes) => this.objectSaved(f, id, file.name, bytes, held));
    if (err) this.host.flash(err, 8000);
  }

  /**
   * A ChemDraw object from a Word file, kept as it came until now, made a drawing here at the
   * size it was shown (one step to undo). False when its drawing can't be read.
   */
  private chemdrawToDrawing(id: number): boolean {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'picture' || !o.embed) return false;
    const notes = new ObjectNotes();
    const got = this.drawingOfChemdraw(f, o, notes);
    if (!got) { this.host.flash('The ChemDraw drawing in this object cannot be read; it is preserved unchanged and opens in Word.', 8000); return false; }
    // (saved as a ChemDraw object again, so it still opens in ChemDraw from Word)
    const next: DocObject = { ...got, ole: o.embed.prog };
    if (!this.putObject(id, next, 'Edit ChemDraw Object')) return false;
    // (in one message: a second would take the first one's place)
    const told = notes.texts();
    if (told.length) this.host.flash(told.join(' '), 9000);
    return true;
  }

  /** A ChemDraw object's drawing, at the size the object was shown, with its look, place and alt text (and what there is to say about it added to `notes`); null when it can't be read. */
  private drawingOfChemdraw(f: DocFile, o: Extract<DocObject, { kind: 'picture' }>, notes: ObjectNotes): Extract<DocObject, { kind: 'drawing' }> | null {
    if (!o.embed || !this.host.chemdrawDrawing) return null;
    let got: { contents: Contents; w: number; notes?: ObjectNotes } | null = null;
    try {
      const cdx = chemdrawCdx(fromDataUrl(o.embed.data).bytes);
      got = cdx ? this.host.chemdrawDrawing(cdx, f.t.drawingStyle) : null;
    } catch {
      got = null;
    }
    if (!got) return null;
    if (got.notes) notes.join(got.notes);
    const textW = f.layout().textW;
    const shown = shownSize({ w: o.w, h: o.h }, o.scale ?? 1, textW);
    const natural = shownSize({ w: got.w, h: 0 }, 1, textW);
    const scale = got.w > 0 && Math.abs(natural.w - shown.w) > 0.01 * shown.w ? Math.round((shown.w / got.w) * 1e4) / 1e4 : undefined;
    return { kind: 'drawing', contents: got.contents, ...(scale ? { scale } : {}), ...(o.look ? { look: o.look } : {}), ...(o.float ? { float: o.float } : {}), ...(o.alt ? { alt: o.alt } : {}), ...(o.rot ? { rot: o.rot } : {}), ...(o.flipH ? { flipH: o.flipH } : {}), ...(o.flipV ? { flipV: o.flipV } : {}) };
  }

  /** How many ChemDraw objects from ChemDraw a document has (kept as they came, or made drawings here). */
  chemdrawObjectCount(f: DocFile): number {
    // (those still in the text: one deleted stays among the objects until the document is saved)
    return [...usedObjects(f.t)].map((id) => f.t.objects[id]).filter((o) => o && ((o.kind === 'picture' && !!o.embed && isChemDraw(o.embed)) || (o.kind === 'drawing' && !!o.ole))).length;
  }

  /**
   * Save As with structures saved as pictures (asked first): every ChemDraw object from ChemDraw
   * made a structure here that is saved as a picture, in one step to undo. Those that couldn't be
   * read stay as they are: returned, with what the others had to say (an abbreviation's
   * stereochemistry not kept...), for the save's own message, which would take the place of one here.
   */
  convertChemdrawObjects(f: DocFile): string[] {
    const objects: Record<number, DocObject> = { ...f.t.objects };
    let failed = 0, changed = false;
    const notes = new ObjectNotes();
    // (those still in the text, as chemdrawObjectCount counts them)
    for (const id of usedObjects(f.t)) {
      const o = objects[id];
      if (!o) continue;
      if (o.kind === 'drawing' && o.ole) {
        const next = { ...o };
        delete next.ole;
        objects[id] = next;
        changed = true;
      } else if (o.kind === 'picture' && o.embed && isChemDraw(o.embed)) {
        const d = this.drawingOfChemdraw(f, o, notes);
        if (d) { objects[id] = d; changed = true; } else failed++;
      }
    }
    if (changed && f.ed.update({ ...f.t, objects } as DocText, 'Convert ChemDraw Objects to Pictures') && this.file === f) this.typingAgain();
    return [...(failed ? [`${failed} ChemDraw object${failed === 1 ? '' : 's'} couldn't be read and stay${failed === 1 ? 's' : ''} unchanged.`] : []), ...notes.texts()];
  }

  /** An embedded object's file was saved in its program: take it back, with a new picture. False when the document could not take it (what is in the file is then nowhere else). */
  private saveCount = new WeakMap<DocFile, Map<number, number>>();
  private async objectSaved(f: DocFile, id: number, name: string, bytes: Uint8Array, held?: Set<string>): Promise<boolean | void> {
    const cur = f.t.objects[id];
    // (false, and said so: the file opened from it is then kept, as it is the only place its changes are)
    const changed = (): boolean => { this.host.flash(`${name} was saved, but the object has changed since: open it again to save its changes.`, 8000); return false; };
    if (cur?.kind !== 'picture' || !cur.embed) return held ? changed() : undefined;
    if (held && !held.has(heldKey(cur.embed))) return changed();
    // (saves of one object are numbered as they start, and the latest started wins, whichever finishes first)
    const counts = this.saveCount.get(f) ?? new Map<number, number>();
    this.saveCount.set(f, counts);
    const mine = (counts.get(id) ?? 0) + 1;
    counts.set(id, mine);
    const embed = withFile(cur.embed, { name, bytes });
    if (!embed) { this.host.flash(`Changes to ${name} can't be saved back into this type of object.`); return false; }
    const pic = this.host.objectPicture && !embed.icon ? await this.host.objectPicture(name, bytes, !!embed.icon) : null;
    const now = f.t.objects[id];
    if (now?.kind !== 'picture' || !now.embed) return held ? changed() : undefined;
    // (a save started after this one: that one is the newer file, and this one must not put its file over it)
    if (counts.get(id) !== mine) return;
    // (the object holds another file now: this one is out of date, and must not put its file over that one)
    if (now.embed !== cur.embed) return changed();
    const next: DocObject = pic ? { ...now, embed, src: pic.src, w: pic.w, h: pic.h, px: pic.px, scale: undefined } : { ...now, embed };
    // (shown as its icon, no new picture: the icon keeps its own pixel size)
    if (pic && !pic.px) delete (next as { px?: unknown }).px;
    // (the document may be behind another one by now)
    if (this.file === f ? !this.putObject(id, next, 'Edit Object') : !f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: next } } as DocText, 'Edit Object')) return false;
    held?.add(heldKey(embed));
    this.host.flash(`${name} was saved: the document has its changes.`);
  }

  /** Show an embedded object as its icon, or as what it holds. */
  private async embeddedIcon(id: number, icon: boolean): Promise<void> {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'picture' || !o.embed || !this.host.objectPicture) return;
    const inside = fileInside(o.embed);
    const name = inside?.name ?? o.embed.name ?? `${objectKind(o.embed)}.${o.embed.ext}`;
    if (!icon && !inside) { this.host.flash(`What this ${objectKind(o.embed)} holds can't be shown here.`); return; }
    const pic = await this.host.objectPicture(name, inside?.bytes ?? new Uint8Array(0), icon);
    // (another document shown meanwhile: its object of that number is another)
    if (this.file !== f) return;
    const cur = f.t.objects[id];
    if (cur?.kind !== 'picture' || !cur.embed) return;
    const embed = { ...cur.embed };
    if (icon) embed.icon = true; else delete embed.icon;
    const next: DocObject = { ...cur, embed, src: pic.src, w: pic.w, h: pic.h, scale: undefined };
    if (pic.px) next.px = pic.px; else delete next.px;
    this.putObject(id, next, icon ? 'Display as Icon' : 'Show Contents');
    this.focus();
  }

  private async insertTable(nest = false): Promise<void> {
    const f = this.file!;
    // typing in a table cell: the new table goes inside the cell
    const host = this.tableTarget();
    const inCell = !!(f.box?.cell && host) || nest;
    if (nest && !f.box?.cell) { this.host.flash('Click in a table cell first.'); return; }
    const got = await ask('Insert Table', [
      { name: 'rows', label: 'Rows', value: '4', type: 'number' },
      { name: 'cols', label: 'Columns', value: '3', type: 'number' },
      { name: 'kind', label: 'Style', value: this.lastTableKind, options: TABLE_KINDS.map(([value, label]) => ({ value, label })) },
    ], { ok: 'Insert', note: 'Edit this table in place, as in Word: click a cell to type, Tab moves to the next cell, and the Table tab adds rows and columns. Cells can hold structures and pictures.' });
    this.focus();
    if (!got || this.file !== f) return;
    // (a number typed, 0 too, stays within 1 and the most; nothing typed, or not a number, is the box's own 4 and 3)
    const count = (v: string, usual: number, most: number) => { const n = v.trim() === '' ? NaN : Number(v); return Math.max(1, Math.min(most, Number.isFinite(n) ? Math.round(n) : usual)); };
    const rows = count(got.rows, 4, 500);
    const cols = count(got.cols, 3, 60);
    this.lastTableKind = got.kind;
    if (inCell && host && got.kind !== 'drawing' && f.box?.cell) {
      // as wide as the cell inside its margins, the columns sharing it
      const hm = cellMargins(host.t, host.r, host.c);
      const room = host.t.cols.slice(host.c, host.c + spanOf(host.t, host.r, host.c)).reduce((a, b) => a + b, 0) - hm.left - hm.right;
      const N = styleOf(f.t, {});
      const lines = got.kind === 'acs' ? 'acs' : got.kind === 'none' ? 'none' : 'grid';
      const t0 = emptyTable(rows, cols, N.size);
      const w = Math.max(6, Math.floor((room / cols) * 100) / 100);
      this.insertNestedTable({ ...t0, cols: Array(cols).fill(w), lines, head: lines === 'grid' ? 0 : t0.head, align: Array(cols).fill('left') });
      return;
    }
    if (got.kind === 'drawing') {
      const id = this.insertObject({ kind: 'drawing', contents: this.host.newTable(rows, cols, f.t.drawingStyle) }, 'Insert Table');
      this.editFigure(id);
      return;
    }
    this.stopBox();
    const lay = f.layout();
    const N = styleOf(f.t, {});
    const lines = got.kind === 'acs' ? 'acs' : got.kind === 'none' ? 'none' : 'grid';
    // columns share the width of the text, as Word's do
    const t0 = emptyTable(rows, cols, N.size);
    const w = Math.floor((lay.textW / cols) * 100) / 100;
    const table: TableData = { ...t0, cols: Array(cols).fill(w), lines, head: lines === 'grid' ? 0 : t0.head, align: Array(cols).fill('left') };
    this.insertTableObject(table);
  }

  /** Put a table into the cell typed into, as a paragraph of its own in the cell, and type into its first cell. */
  private insertNestedTable(table: TableData): void {
    const f = this.file!;
    const b = f.box;
    if (!b?.cell) return;
    const id = nextObjectId(f.t);
    const bed = b.ed;
    const style = bed.typingStyle();
    const text = bed.text;
    const nl = { ...style, text: '\n' };
    const runs = [...(bed.start > 0 && text[bed.start - 1] !== '\n' ? [nl] : []), objectRun(id, style), ...(bed.end < text.length && text[bed.end] !== '\n' ? [nl] : [])];
    if (!this.pasteWith({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'table', table } } } as DocText, () => {
      f.joinBox(() => bed.replace(bed.start, bed.end, runs, undefined, 'edit'));
    }, 'Insert Table')) return;
    b.recorded = false;
    this.startCell(id, 0, 0, 'start');
  }

  /** Put a table in the text as a paragraph of its own (after the caret's paragraph text), and type into its first cell. False when a protected document turned it away. */
  private insertTableObject(table: TableData, kind: string | null = 'Insert Table', type = true, inside: DocText['objects'] = {}): boolean {
    const f = this.file!;
    const ed = f.ed;
    const id = nextObjectId(f.t);
    const text = ed.text;
    const p = paraAt(text, ed.start);
    const r = paraRange(text, p);
    const style = ed.typingStyle();
    // a table is a paragraph of its own: after this one (unless it is empty), with an empty paragraph to carry on typing in
    const runs = r.end === r.start ? [objectRun(id, style)] : [{ ...style, text: '\n' }, objectRun(id, style)];
    if (!this.pasteWith({ ...f.t, objects: { ...f.t.objects, ...inside, [id]: { kind: 'table', table } } } as DocText, () => ed.replace(r.end, r.end, runs, undefined, null), kind)) return false;
    if (!rt.plainText(f.t.runs).slice(objectOffsets(f.t.runs).get(id)! + 1).startsWith('\n')) {
      const at = objectOffsets(f.t.runs).get(id)! + 1;
      ed.replace(at, at, [{ ...style, text: '\n' }], undefined, null);
    }
    // a table's paragraph has no spacing or indent of its own (as in Word)
    const tp = paraAt(ed.text, objectOffsets(f.t.runs).get(id)!);
    ed.setParas(tp, tp, { spaceBefore: 0, spaceAfter: 0, firstLine: 0, indent: undefined, list: undefined }, null);
    // (a pasted table leaves the caret in the paragraph after it)
    if (type) this.startCell(id, 0, 0, 'start');
    else ed.setCaret(Math.min(ed.text.length, objectOffsets(f.t.runs).get(id)! + 2), false);
    return true;
  }

  /**
   * References > Insert Caption: a numbered caption paragraph ("Figure 2. ") under the
   * paragraph the caret is in, or above it (for a scheme or table, as journals set them, or
   * when asked), ready to type into.
   */
  /** Where the last caption went (kept while the program is open). */
  private captionPlace: 'usual' | 'above' | 'below' = 'usual';

  private async insertCaption(): Promise<void> {
    const f = this.file!;
    const got = await ask('Insert Caption', [
      { name: 'name', label: 'Label', value: 'Figure', options: CAPTION_NAMES.map((n) => ({ value: n, label: n })) },
      { name: 'prefix', label: 'Prefix', value: '', options: [{ value: '', label: 'Nothing (Figure 1)' }, { value: 'S', label: 'S (Figure S1, for Supporting Information)' }] },
      { name: 'place', label: 'Position', value: this.captionPlace, help: 'Journal style places Scheme and Table captions above the item and other captions below it.', options: [{ value: 'usual', label: 'Journal style' }, { value: 'above', label: 'Above the selected item' }, { value: 'below', label: 'Below the selected item' }] },
    ], { ok: 'Insert', note: 'Captions number themselves in order, and references to them follow when they move.' });
    this.focus();
    if (!got || this.file !== f) return;
    // (an object picked in a table cell or text box: its caption goes there with it, as in Word; a note holds no number, so there it goes in the text)
    const b = f.box;
    if (b && this.boxTakes(f, 'seq') && this.pickedObject() !== null) { this.captionInBox(f, b, got); return; }
    // the numbering, the words and the Caption style: one step of Undo
    f.ed.together(() => this.putCaption(f, got));
  }

  /** The caption's place, and its words with number `id`. */
  private captionOf(f: DocFile, got: Record<string, string>, id: number): { above: boolean; runs: TextRun[]; cap: rt.RunStyle } {
    this.captionPlace = got.place === 'above' || got.place === 'below' ? got.place : 'usual';
    const above = got.place === 'above' || (got.place !== 'below' && (got.name === 'Table' || got.name === 'Scheme'));
    const cap = runStyleOf(f.t.styles.Caption);
    return { above, runs: captionRuns(got.name, got.prefix, id, cap), cap };
  }

  /** A caption above or below the paragraph of the object picked in the table cell or text box typed into: one step of Undo. */
  private captionInBox(f: DocFile, b: NonNullable<DocFile['box']>, got: Record<string, string>): void {
    const ed = b.ed;
    const id = nextObjectId(f.t);
    const { above, runs, cap } = this.captionOf(f, got, id);
    const p = paraAt(ed.text, ed.start), r = paraRange(ed.text, p);
    const br: TextRun = { ...cap, text: '\n' };
    const line = above ? p : p + 1;
    const len = rt.plainText(runs).length;
    if (!this.pasteWith({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'seq', name: got.name } } } as DocText, () => f.joinBox(() => {
      if (above) ed.replace(r.start, r.start, [...runs, br], undefined, 'Insert Caption');
      else ed.replace(r.end, r.end, [br, ...runs], undefined, 'Insert Caption');
      const styled = setParaStyle({ ...f.t, runs: ed.t.runs, paras: ed.t.paras } as DocText, line, line, 'Caption');
      ed.update({ ...ed.t, runs: styled.runs, paras: styled.paras }, null);
      ed.setCaret(above ? r.start + len : r.end + 1 + len);
    }), 'Insert Caption')) return;
    this.typingAgain();
  }

  private putCaption(f: DocFile, got: Record<string, string>): void {
    const ed = f.ed;
    const id = nextObjectId(f.t);
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'seq', name: got.name } } } as DocText, 'Insert Caption')) return;
    const text = ed.text;
    const p = paraAt(text, ed.focus);
    const r = paraRange(text, p);
    const { above, runs, cap } = this.captionOf(f, got, id);
    const len = runs.reduce((a, x) => a + x.text.length, 0);
    const empty = r.start === r.end;
    if (empty) {
      ed.replace(r.start, r.end, runs, undefined, 'Insert Caption');
      ed.setParas(p, p, NO_LIST, null);
      ed.update(setParaStyle(f.t, p, p, 'Caption'), 'Insert Caption');
      ed.setCaret(r.start + len);
    } else if (above) {
      ed.replace(r.start, r.start, [...runs, { ...cap, text: '\n' }], undefined, 'Insert Caption');
      ed.setParas(p, p, NO_LIST, null);
      ed.update(setParaStyle(f.t, p, p, 'Caption'), 'Insert Caption');
      ed.setCaret(r.start + len);
    } else {
      ed.replace(r.end, r.end, [{ ...cap, text: '\n' }, ...runs], undefined, 'Insert Caption');
      ed.setParas(p + 1, p + 1, NO_LIST, null);
      ed.update(setParaStyle(f.t, p + 1, p + 1, 'Caption'), 'Insert Caption');
      ed.setCaret(r.end + 1 + len);
    }
  }

  /** References > Cross-reference: "Figure 2" in the text, following that caption's number. */
  private async crossReference(): Promise<void> {
    await this.inserts.crossReference();
  }

  /** The number a new compound put in at the caret would get: that of one tried there, in the box typed in if it goes there. */
  private nextCompound(f: DocFile): string {
    const inBox = this.boxKind(f);
    const b = f.box?.cell || (inBox && BOX_TAKES[inBox]('seq')) ? f.box : null;
    const ed = b?.ed ?? f.ed;
    const id = nextObjectId(f.t);
    const len = ed.text.length;
    const runs = [...rt.sliceRuns(ed.t.runs, 0, ed.start), objectRun(id, {}), ...rt.sliceRuns(ed.t.runs, ed.end, len)];
    const t = b ? b.made({ runs, paras: ed.t.paras ?? [] }) : { ...f.t, runs };
    return (t && fieldTexts({ ...t, objects: { ...t.objects, [id]: { kind: 'seq', name: COMPOUND } } }).get(id)) ?? '1';
  }

  /**
   * References > Compound Number: a new compound's number (the next one, in bold), or another
   * mention of a compound already numbered. Numbers follow the order compounds are first
   * mentioned in, so they change by themselves when text is added or moved.
   */
  private async compoundNumber(): Promise<void> {
    const f = this.file!;
    // (numbered as the page shows them, those in a table cell or text box too; one deleted in text the markup view hides is not offered)
    const shown = fieldTexts(f.t, undefined, undefined, f.gone);
    const lined = flatRuns(f.t, true, f.gone);
    const at = objectOffsets(lined);
    const text = rt.plainText(lined);
    const compounds = [...at.entries()].filter(([id]) => { const o = f.t.objects[id]; return o?.kind === 'seq' && o.name === COMPOUND && shown.has(id); })
      // (a compound whose first number was deleted: by the first mention left, which stands for it)
      .concat([...compoundStandIns(f.t, objectsInText(lined))].map(([id, ref]): [number, number] => [id, at.get(ref)!]))
      .sort((a, b) => a[1] - b[1]);
    // where each is first mentioned, to tell them apart: the words before its number, with the numbers in them
    const idAt = new Map([...at.entries()].map(([id, off]) => [off, id]));
    const options = compounds.map(([id, off]) => {
      const start = Math.max(text.lastIndexOf('\n', off - 1) + 1, off - 40);
      let before = '';
      for (let i = start; i < off; i++) before += text[i] === OBJECT_CHAR ? shown.get(idAt.get(i) ?? -1) ?? '' : text[i];
      before = before.trim();
      const n = shown.get(idAt.get(off)!);
      return { value: String(id), label: `${n}${before ? `: …${before} ${n}` : ''}` };
    });
    const next = this.nextCompound(f);
    const got = await ask('Compound Number', [{
      name: 'which', label: 'Compound', value: 'new', compact: true,
      options: [{ value: 'new', label: `A new compound (${next})` }, ...options],
    }], {
      ok: 'Insert',
      note: 'Compounds are numbered in the order they are first mentioned, in bold. Choose one already numbered to mention it again: '
        + 'its number follows if the numbers change. Type a letter after a number for a series (2a, 2b).',
    });
    this.focus();
    if (!got || this.file !== f) return;
    // (the text typed in: the table cell's, when it is being typed in)
    const before = f.textEd.typingStyle();
    if (got.which === 'new') this.insertObject({ kind: 'seq', name: COMPOUND }, 'Insert Compound Number', { bold: true });
    else this.insertObject({ kind: 'ref', target: Number(got.which) }, 'Insert Compound Number', { bold: true });
    // what is typed next looks as it did before the number
    f.textEd.setStyle({ bold: before.bold });
  }

  // ---------------------------------------------------------------- references

  /** References > Manage References: the document's reference list and citation style. */
  async manageReferences(): Promise<void> {
    if (!this.file) return;
    await this.host.openReferences();
    this.focus();
  }

  /**
   * References > Insert Citation: the numbers of the references chosen, in superscript, which
   * follow the order references are first cited in. With a citation picked (or double-clicked),
   * changes what it cites.
   */
  private async insertCitation(at?: number): Promise<void> {
    const f = this.file!;
    const ed = f.ed;
    const given = at === undefined ? undefined : f.t.objects[at];
    const cur = given?.kind === 'cite' ? { id: at!, o: given } : this.pickedField('cite');
    const refs = await chooseReferences(f.t, cur?.o.refs ?? [], async () => {
      await this.host.openReferences();
      return this.file === f ? f.t : null;
    }, f.gone);
    this.focus();
    if (!refs || this.file !== f) return;
    const was = cur ? f.t.objects[cur.id] : undefined;
    if (cur && was?.kind === 'cite' && refs.join('\n') === was.refs.join('\n')) { f.textEd.setCaret(f.textEd.end); return; } // (nothing to change)
    if (cur && f.t.objects[cur.id]?.kind === 'cite') {
      ed.update({ ...f.t, objects: { ...f.t.objects, [cur.id]: citeRefs((f.t.objects[cur.id] as typeof cur.o), refs) } } as DocText, 'Edit Citation');
      this.typingAgain();
      f.textEd.setCaret(f.textEd.end);
      return;
    }
    // (the text typed in: the table cell's, when it is being typed in)
    const before = f.textEd.typingStyle();
    this.insertObject({ kind: 'cite', refs }, 'Insert Citation', { sup: citeSuper(formatOf(f.t)) || undefined, sub: undefined });
    // what is typed next looks as it did before the citation
    f.textEd.setStyle({ sup: before.sup });
  }

  /**
   * References > Zotero: one of Zotero's commands (Add/Edit Citation, Add/Edit Bibliography,
   * Refresh, Document Preferences, Unlink Citations), run by the Zotero app on this computer as
   * its Word plugin's are (zotero-live.ts). All it changes is one step to undo.
   */
  private async zotero(command: ZoteroCommand, cite?: number): Promise<void> {
    const f = this.file;
    if (!f) return;
    const post = this.host.zoteroPost;
    if (!post) {
      this.host.flash('Zotero citing needs the desktop app. In the browser, use Insert Citation, or add Zotero references in the Reference Manager.', 8000);
      return;
    }
    // (what can't be done here is said before Zotero's window opens; unlinking isn't tracked in notes and cells)
    const p = f.t.protect;
    if (p && p.edit !== 'trackedChanges') { this.host.flash(PROTECT_REFUSED[p.edit], 7000); return; }
    if (p && command === 'removeCodes') { this.host.flash('Citations can\'t be unlinked while this document is protected. To remove protection, use Review ▸ Restrict Editing.', 7000); return; }
    if (this.zoteroRunning) { this.host.flash('Zotero is still working on this document (finish in Zotero\'s window first).'); return; }
    this.zoteroRunning = true;
    // (the command's changes are one step: each joins the step before only while that is still the
    // command's own, so typing done while Zotero waits keeps a step of its own)
    let step: object | undefined | false = false;
    const kind = (): string | null => (step !== false && f.ed.lastStep === step ? null : 'Zotero');
    // (a change the document's protection turned away leaves the step before, which can be the user's typing)
    const did = <T>(fn: () => T): T => { const was = f.ed.lastStep, got = f.asZotero(fn); if (f.ed.lastStep !== was) step = f.ed.lastStep; return got; };
    // (a table cell typed into holds a copy of its text: it starts again from the text as Zotero left it)
    const again = () => {
      const now = f.box?.ed.collapsed ? f.box.ed.typingStyle() : null;
      if (f.box) this.typingAgain(f);
      // (what is typed next after the citation keeps its own place on the line)
      if (now && f.box?.ed.collapsed) f.box.ed.setStyle({ sup: now.sup, sub: now.sub });
    };
    const at = (id: number): number | undefined => objectOffsets(f.ed.t.runs).get(id);
    let docId = this.zoteroIds.get(f);
    if (!docId) { docId = `chem-illustrator-${Math.random().toString(36).slice(2, 12)}`; this.zoteroIds.set(f, docId); }
    const host: ZoteroHost = {
      docId,
      text: () => f.t,
      change: (t, moved) => did(() => { f.ed.update(t, kind(), ...(moved ? [moved(f.ed.anchor), moved(f.ed.focus)] as const : [])); again(); }),
      tracking: () => (f.t.track ? f.ed.track?.() ?? null : null),
      replaceObject: (id, runs) => {
        const i = at(id);
        if (i === undefined) { const t = replaceInCells(f.t, id, runs); if (t) did(() => { f.ed.update(t, kind()); again(); }); return; }
        const { anchor, focus } = f.ed;
        const shift = (x: number) => (x > i ? Math.max(i, x + rt.plainText(runs).length - 1) : x);
        did(() => f.ed.replace(i, i + 1, runs, undefined, kind()));
        f.ed.select(shift(anchor), shift(focus));
      },
      picked: () => (cite !== undefined && f.t.objects[cite]?.kind === 'cite' ? cite : this.file === f ? this.pickedField('cite')?.id ?? this.pickedField('bib')?.id ?? null : null),
      // (nor in a protected document that would turn the citation away)
      canInsert: () => this.file === f && !(f.box && !f.box.cell) && (!f.t.protect || (f.t.protect.edit === 'trackedChanges' && !!f.t.track)),
      inCell: () => !!f.box?.cell,
      insert: (o, sup) => {
        // (the text typed in: the table cell's, when it is being typed in)
        const before = f.textEd.typingStyle();
        const id = did(() => this.insertObject(o, kind(), { sup: (sup ?? citeSuper(formatOf(f.t))) || undefined, sub: undefined }));
        f.textEd.setStyle({ sup: before.sup });
        return id;
      },
      ownParagraph: (id) => {
        const i = at(id);
        if (i === undefined) return;
        const text = f.ed.text;
        const look = breakBeside(f.ed.t.runs, id);
        if (i + 1 < text.length && text[i + 1] !== '\n') did(() => f.ed.replace(i + 1, i + 1, [look], undefined, kind()));
        if (i > 0 && text[i - 1] !== '\n') did(() => f.ed.replace(i, i, [look], undefined, kind()));
      },
      select: (id) => { const i = at(id); if (i !== undefined && this.file === f) f.ed.select(i, i + 1); },
      choose: (text, labels) => choose('Zotero', text, labels, 0),
      activate: () => this.host.activateWindow?.(),
    };
    try {
      const got = await runZotero(command, host, post);
      if (got === 'offline') this.host.flash('Zotero isn\'t running. Start the Zotero app (version 7 or later) on this computer, then try again.', 7000);
      else if (got === 'busy') this.host.flash('Zotero is busy with a citation in another document. Finish there, then try again.', 6000);
    } catch (e) {
      this.host.flash(`Zotero: ${e instanceof Error ? e.message : String(e)}`, 8000);
    } finally {
      this.zoteroRunning = false;
      this.redraw();
    }
  }

  /**
   * References > Bibliography: a "References" heading and the bibliography after the paragraph
   * the caret is in. It lists the references cited, in citation order, in the citation style,
   * and changes by itself as citations are added, moved or removed.
   */
  private insertBibliography(): void {
    const f = this.file!;
    const ed = f.ed;
    const used = new Set(objectsInText(f.t.runs));
    if (Object.entries(f.t.objects).some(([k, o]) => o.kind === 'bib' && used.has(Number(k)))) {
      this.host.flash('This document has a bibliography already; this adds another (both show the same list).', 6000);
    }
    const id = nextObjectId(f.t);
    const kind = 'Insert Bibliography';
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'bib' } } } as DocText, kind)) return;
    const text = ed.text;
    const p = paraAt(text, ed.focus);
    const r = paraRange(text, p);
    const head = runStyleOf(f.t.styles.Heading1 ?? styleOf(f.t, undefined));
    const normal = runStyleOf(styleOf(f.t, undefined));
    const empty = r.start === r.end;
    const runs: TextRun[] = [...(empty ? [] : [{ ...normal, text: '\n' }]), { ...head, text: 'References' }, { ...head, text: '\n' }, objectRun(id, normal)];
    if (!ed.replace(empty ? r.start : r.end, empty ? r.start : r.end, runs, undefined, null)) return;
    const h = empty ? p : p + 1;
    ed.setParas(h, h + 1, NO_LIST, null);
    ed.update(setParaStyle(setParaStyle(f.t, h, h, f.t.styles.Heading1 ? 'Heading1' : 'Normal'), h + 1, h + 1, 'Normal'), null);
    const at = objectOffsets(f.t.runs).get(id);
    if (at !== undefined) ed.setCaret(at + 1);
    if (!(f.t.references ?? []).length) this.host.flash('The bibliography lists the references cited. Add references with References ▸ Manage References, and cite them with Insert Citation.', 8000);
  }

  /**
   * References > Table of Contents: the headings and their page numbers, in a paragraph of their
   * own after the one the caret is in (before it, with the caret at its start), with a Contents heading (in a style the contents leave
   * out). It changes by itself as headings are added, renamed or moved to other pages.
   * Double-click it to choose how many heading levels it shows.
   */
  private async insertToc(): Promise<void> {
    const f = this.file!;
    const levels = (await this.askTocLevels(3, 'Insert'))?.levels;
    if (!levels || this.file !== f) return;
    const ed = f.ed;
    const id = nextObjectId(f.t);
    const kind = 'Insert Table of Contents';
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'toc', levels } } } as DocText, kind)) return;
    if (insertTitledBlock(ed, id, 'Contents') === null) return;
    if (!tocEntries(f.t, levels).length) this.host.flash('The table of contents lists Heading 1, 2 and 3 paragraphs (Home ▸ Styles). Apply those styles to your headings to list them here with page numbers.', 9000);
  }

  private async askTocLevels(now: number, ok: string, wordLook = false): Promise<{ levels: number; wordLook: boolean } | null> {
    const got = await ask('Table of Contents', [
      { name: 'levels', label: 'Show levels', value: String(now), options: [{ value: '1', label: 'Level 1' }, { value: '2', label: 'Levels 1–2' }, { value: '3', label: 'Levels 1–3' }] },
      // a table from a Word file shows its entries as Word last did, until switched to the TOC styles (as Word's Update Table does)
      ...(wordLook ? [{ name: 'look', label: 'Entry formatting', value: 'word', options: [{ value: 'word', label: 'As in the Word file' }, { value: 'styles', label: 'TOC 1 to 3 styles' }] }] : []),
    ], { ok, note: 'The table of contents updates automatically as headings change or move. In Word, right-click ▸ Update Field after editing there.' });
    return got ? { levels: Math.max(1, Math.min(3, Number(got.levels) || 3)), wordLook: wordLook && got.look !== 'styles' } : null;
  }

  /** Double-click on the contents: how many levels they show, and (from a Word file) whether they keep Word's look. */
  private async tocOptions(id: number): Promise<void> {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'toc') return;
    const got = await this.askTocLevels(o.levels, 'Apply', !!o.look);
    if (!got || (got.levels === o.levels && got.wordLook === !!o.look) || this.file !== f) return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { ...o, levels: got.levels, look: got.wordLook ? o.look : undefined } } } as DocText, 'Table of Contents');
  }

  /**
   * References > Insert Table of Figures: the captions of one label (Figure, Scheme, Table,
   * Chart, or all of them) with their page numbers, in a paragraph of its own after the one the
   * caret is in, with a heading. Like the contents it changes by itself; double-click it to
   * choose another label.
   */
  private async insertTof(): Promise<void> {
    const f = this.file!;
    const name = await this.askTofName('Figure', 'Insert');
    if (name === null || this.file !== f) return;
    const ed = f.ed;
    const id = nextObjectId(f.t);
    const kind = 'Insert Table of Figures';
    if (!ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'tof', name } } } as DocText, kind)) return;
    if (insertTitledBlock(ed, id, name ? `List of ${name === 'Chart' ? 'Charts' : `${name}s`}` : 'List of Figures, Schemes and Tables') === null) return;
    if (!tofEntries(f.t, name).length) this.host.flash(`The table of figures lists the ${name ? `${name} ` : ''}captions made with References ▸ Insert Caption. Add captions and they appear here with their page numbers.`, 9000);
  }

  private async askTofName(now: string, ok: string): Promise<string | null> {
    const got = await ask('Table of Figures', [
      { name: 'name', label: 'Captions listed', value: now, options: TOF_NAMES.map((n) => ({ value: n, label: n ? `${n} captions` : 'All captions (figures, schemes, tables, charts)' })) },
    ], { ok, note: 'Lists each caption with its page number and updates automatically. In Word, right-click ▸ Update Field after editing there.' });
    return got ? got.name : null;
  }

  /** Double-click on a table of figures: the captions it lists. */
  private async tofOptions(id: number): Promise<void> {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'tof') return;
    const name = await this.askTofName(o.name, 'Apply');
    if (name === null || name === o.name || this.file !== f) return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'tof', name } } } as DocText, 'Table of Figures Captions');
  }

  // ---------------------------------------------------------------- footnotes and endnotes

  /**
   * References > Insert Footnote (Ctrl+Alt+F) or Insert Endnote (Ctrl+Alt+D): the next number in
   * superscript at the caret, and the caret in the note's own text (at the foot of the page, or
   * after the text), as in Word. Escape goes back to the number; deleting the number deletes the note.
   */
  private insertNote(end: boolean): void {
    const f = this.file!;
    if (f.box) {
      this.host.flash(`${end ? 'Endnotes' : 'Footnotes'} go in the document's text: click in the text first (not in a text box, table cell, note, header or footer).`, 6000);
      return;
    }
    const st = noteStyle(f.t);
    const id = this.insertObject({ kind: 'note', end: end || undefined, runs: [{ ...runStyleOf(st), text: '' }] }, end ? 'Insert Endnote' : 'Insert Footnote', { sup: true, sub: undefined });
    // what is typed next in the text isn't in superscript
    f.ed.setStyle({ sup: undefined });
    this.startBox(id);
  }

  /** The footnote or endnote whose number is at an offset in the text (or just before it). */
  private noteAt(offset: number): number | null {
    const f = this.file;
    if (!f) return null;
    for (const at of [offset, offset - 1]) {
      const obj = at >= 0 ? rt.sliceRuns(f.t.runs, at, at + 1)[0]?.obj : undefined;
      if (obj !== undefined && f.t.objects[obj]?.kind === 'note') return obj;
    }
    return null;
  }

  /** A footnote made an endnote, or an endnote a footnote. */
  private convertNote(id: number): void {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'note') return;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { ...o, end: o.end ? undefined : true } } } as DocText, o.end ? 'Convert to Footnote' : 'Convert to Endnote');
  }

  /**
   * References > Footnote Options (Word's Footnote and Endnote dialog): how footnotes and endnotes
   * are numbered, and turning all of one kind into the other.
   */
  private async noteOptions(): Promise<void> {
    const f = this.file!;
    const FORMATS: NoteFormat[] = ['decimal', 'lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter', 'chicago'];
    const options = FORMATS.map((v) => ({ value: v, label: [1, 2, 3].map((n) => noteLabel(n, v)).join(', ') }));
    // (those whose number is still in the text: a deleted one stays among the objects until the document is saved)
    const notes = [...usedObjects(f.t)].map((id) => f.t.objects[id]).filter((o) => o?.kind === 'note');
    const feet = notes.filter((o) => o.kind === 'note' && !o.end).length, ends = notes.length - feet;
    const got = await ask('Footnote and Endnote', [
      { name: 'foot', label: 'Footnotes numbered', value: f.t.notes?.foot ?? FOOT_FORMAT, options },
      { name: 'end', label: 'Endnotes numbered', value: f.t.notes?.end ?? END_FORMAT, options },
      { name: 'convert', label: 'Convert', value: '', options: [
        { value: '', label: 'Leave them as they are' },
        { value: 'toEnd', label: `All footnotes to endnotes (${feet})` },
        { value: 'toFoot', label: `All endnotes to footnotes (${ends})` },
        { value: 'swap', label: 'Swap footnotes and endnotes' },
      ] },
    ], { ok: 'Apply', note: 'Footnotes sit at the bottom of their page, endnotes after the text. Insert them with References ▸ Insert Footnote (Ctrl+Alt+F) or Insert Endnote (Ctrl+Alt+D); delete one by deleting its number in the text.' });
    this.focus();
    if (!got || this.file !== f) return;
    const foot = got.foot as NoteFormat, end = got.end as NoteFormat;
    const objects = { ...f.t.objects };
    for (const [k, o] of Object.entries(objects)) {
      if (o.kind !== 'note') continue;
      const toEnd = got.convert === 'toEnd' ? true : got.convert === 'toFoot' ? false : got.convert === 'swap' ? !o.end : !!o.end;
      if (toEnd !== !!o.end) objects[Number(k)] = { ...o, end: toEnd || undefined };
    }
    const fmts = { ...(foot !== FOOT_FORMAT ? { foot } : {}), ...(end !== END_FORMAT ? { end } : {}) };
    f.ed.update({ ...f.t, objects, notes: Object.keys(fmts).length ? fmts : undefined } as DocText, 'Footnote Options');
  }

  // ---------------------------------------------------------------- equations

  /** The equation picked (a selection of just its character), or the one just before the caret. */
  private pickedMath(): number | null {
    const f = this.file;
    if (!f) return null;
    const ed = f.textEd;
    const at = ed.end - ed.start === 1 ? ed.start : ed.collapsed ? ed.focus - 1 : -1;
    const id = at >= 0 ? rt.sliceRuns(ed.t.runs, at, at + 1)[0]?.obj : undefined;
    return id !== undefined && f.t.objects[id]?.kind === 'math' ? id : null;
  }

  /**
   * Insert > Equation: typed as LaTeX in the equation window. On a line of its own it gets a
   * centred paragraph of its own (after the one the caret is in, unless that one is empty).
   * Typing in a table cell, it goes into the cell.
   */
  private async insertEquation(): Promise<void> {
    const f = this.file!;
    const cell = f.box?.cell || this.boxTakes(f, 'math') ? f.box : null;
    const ed = cell?.ed ?? f.ed;
    const style = ed.typingStyle();
    const font = style.font ?? styleOf(f.t, undefined).font;
    const text0 = ed.text;
    const r0 = paraRange(text0, paraAt(text0, ed.focus));
    const got = await askEquation({ tex: '', display: (!cell && r0.start === r0.end) || /[:：]\s*$/.test(text0.slice(r0.start, ed.focus)), font, ok: 'Insert' });
    // (the tab, or the cell or box, was left while the equation was typed)
    if (!got || this.file !== f || (cell && f.box !== cell)) return;
    const id = nextObjectId(f.t), was = f.t;
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [id]: { kind: 'math', tex: got.tex } } } as DocText, 'Insert Equation');
    if (f.t === was) return;
    // (in a cell or text box, its text joins the step of Undo just made)
    f.joinBox(() => this.placeEquation(ed, id, style, got.display));
    if (cell) { cell.recorded = false; this.typingAgain(f); }
  }

  /** An equation's character put at the caret, or with `display` in a centered paragraph of its own; the caret goes after it. */
  private placeEquation(ed: TextEditing, id: number, style: rt.RunStyle, display: boolean): void {
    const run = equationRun(id, style);
    if (!display) {
      ed.replace(ed.start, ed.end, [run], undefined, null);
    } else {
      const text = ed.text;
      const p = paraAt(text, ed.focus);
      const r = paraRange(text, p);
      const empty = r.start === r.end;
      const before = carriedPara(ed.t.paras[p] ?? {});
      // the text goes on below it in a paragraph like the one before, not centred (a cell that ends with it needs no empty line there)
      const last = ed !== this.file!.ed && r.end === text.length;
      ed.replace(empty ? r.start : r.end, empty ? r.start : r.end, [...(empty ? [] : [{ ...style, text: '\n' }]), run, ...(last ? [] : [{ ...style, text: '\n' }])], undefined, null);
      const h = empty ? p : p + 1;
      ed.setParas(h, h, { align: 'center', list: undefined, level: undefined, firstLine: undefined }, null);
      if (!last) ed.setParas(h + 1, h + 1, { align: undefined, list: undefined, level: undefined, ...before }, null);
    }
    const at = objectOffsets(ed.t.runs).get(id);
    if (at !== undefined) ed.setCaret(at + (display ? 2 : 1));
  }

  /** Change an equation (double-click it). Emptying it leaves it as it was; delete it like a letter. */
  private async editEquation(id: number): Promise<void> {
    const f = this.file!;
    const o = f.t.objects[id];
    if (o?.kind !== 'math') return;
    const run = f.textEd.t.runs.find((r) => r.obj === id);
    const got = await askEquation({ tex: o.tex, font: run?.font ?? styleOf(f.t, undefined).font, ok: 'Apply' });
    // (another document shown, or the equation taken out, while the window was open: nothing to change here)
    if (!got || got.tex === o.tex || this.file !== f || f.t.objects[id] !== o) return;
    this.putObject(id, { kind: 'math', tex: got.tex }, 'Change Equation');
  }

  // ---------------------------------------------------------------- tracked changes

  /** Review > Track Changes: on or off for this document (the first time, ask for the name to put on changes). */
  private async toggleTracking(): Promise<void> {
    const f = this.file!;
    if (!f.t.track && !reviewAuthor() && !(await this.askReviewName())) return;
    const on = !f.t.track;
    if (!f.ed.update({ ...f.t, track: on || undefined } as DocText, on ? 'Track Changes On' : 'Track Changes Off')) return;
    this.host.flash(on ? `Tracking changes as ${reviewAuthor()}: what you type is underlined and what you delete is struck through, until accepted or rejected (Review tab).` : 'Changes are no longer tracked. Changes already marked stay until accepted or rejected.', 7000);
  }

  /**
   * Review > Compare (or Combine): two documents, open in tabs or chosen from files, and a new
   * document with the differences as tracked changes, as Word makes.
   */
  private async compare(combine: boolean): Promise<void> {
    const f = this.file!;
    const open = this.host.openDocuments?.() ?? [];
    const here = open.find((d) => d.t === f.t) ?? { name: 'This document', t: f.t };
    const others = open.filter((d) => d.t !== f.t);
    const FILE = '__file';
    const choices = [here, ...others].map((d, i) => ({ value: String(i), label: d.name }));
    choices.push({ value: FILE, label: 'Choose a Document File…' });
    const got = await ask(combine ? 'Combine Documents' : 'Compare Documents', [
      { name: 'a', label: 'Original document', value: '0', options: choices },
      { name: 'b', label: 'Revised document', value: others.length ? '1' : FILE, options: choices },
      { name: 'who', label: combine ? 'Label untracked changes in the revised document with' : 'Label changes with', value: reviewAuthor() || 'Revised', help: combine ? 'Changes already tracked in either document keep their own names.' : 'The name shown on each change found.' },
      { name: 'level', label: 'Show changes at', value: 'word', options: [{ value: 'word', label: 'Word level (whole words)' }, { value: 'char', label: 'Character level (letter by letter)' }] },
    ], {
      ok: combine ? 'Combine' : 'Compare',
      note: combine
        ? 'Puts two reviewers\' copies of one document together in a new document: each reviewer\'s tracked changes, with their names, ready to accept or reject (Review ▸ Accept and Reject).'
        : 'Opens a new document showing changes from the original as tracked changes (deletions struck through, insertions underlined). Existing tracked changes are accepted first; formatting-only changes aren\'t marked.',
    });
    if (!got) return;
    const list = [here, ...others];
    const take = async (v: string) => (v === FILE ? (await this.host.pickDocument?.()) ?? null : list[Number(v)] ?? null);
    const a = await take(got.a);
    if (!a) return;
    const b = await take(got.b);
    if (!b) return;
    // (what reading a chosen file left out, such as pictures, comes after the result: both go in the one status line)
    const readNotes = [a, b].map((d) => ({ name: d.name, warnings: (d as { warnings?: string[] }).warnings }));
    if (a.t === b.t) { this.host.flash('Choose two different documents to compare.'); return; }
    const opts = { author: got.who.trim() || 'Revised', level: got.level === 'char' ? 'char' as const : 'word' as const };
    const { doc, changes, titlesKept } = combine ? combineDocuments(a.t, b.t, opts) : { ...compareDocuments(a.t, b.t, opts), titlesKept: [] };
    this.host.showDocument?.(doc, compareTitle(combine, a, b));
    const kept = titlesKeptMessage(titlesKept);
    this.host.flash([compareMessage(changes, readNotes), kept].filter(Boolean).join(' '), kept || readNotes.some((d) => d.warnings?.length) ? 12000 : 7000);
  }

  /** The name put on your changes (kept in your settings). */
  askReviewName(): Promise<boolean> {
    return askReviewName(() => this.host.reviewNameChanged?.());
  }


  /** Accept or reject the changes in the selection, or the one at the caret, then go to the next. */
  private decideChange(accept: boolean): void {
    const f = this.file!;
    // in a text box or table cell being typed in, its own changes
    const ed = f.textEd;
    const all = changesIn(ed.t.runs);
    let start = ed.start, end = ed.end;
    if (start === end) {
      const c = all.find((x) => x.start <= start && start < x.end) ?? all.find((x) => x.start === start || x.end === start);
      if (!c) { this.goToChange(true); return; }
      start = c.start; end = c.end;
    }
    if (!all.some((x) => x.start < end && x.end > start)) { this.goToChange(true); return; }
    if (this.decisionsLocked()) return;
    // the caret stays where the change was; what follows moved up by what was taken away
    const was = f.t;
    ed.update(decide(ed.t, accept, start, end), accept ? 'Accept Change' : 'Reject Change', start, start);
    this.goToChange(true, start);
    if (numbersLeft(was, f.t)) this.host.flash(REFRESH_NUMBERS, 8000);
  }

  /**
   * A protected document's tracked changes can't be accepted or rejected (Word turns the
   * buttons off): rejecting reads the same once changes are set aside, so the edit guard alone
   * would let it through. Says so and answers true when that is the case.
   */
  private decisionsLocked(): boolean {
    const p = this.file?.t.protect;
    if (!p) return false;
    this.host.flash(PROTECT_REFUSED[p.edit], 6000);
    return true;
  }

  private decideAll(accept: boolean): void {
    const f = this.file!;
    const n = countChanges(f.t);
    if (!n) { this.host.flash('There are no tracked changes in this document.'); return; }
    if (this.decisionsLocked()) return;
    // text boxes and table cells too, so stop typing in one first (its text is about to change)
    if (f.box) this.stopBox();
    const was = f.t;
    if (!f.ed.update(decideEverywhere(f.t, accept), accept ? 'Accept All Changes' : 'Reject All Changes', f.ed.start, f.ed.start)) return;
    const said = `${accept ? 'Accepted' : 'Rejected'} ${n} change${n === 1 ? '' : 's'}.`;
    if (numbersLeft(was, f.t)) this.host.flash(`${said} ${REFRESH_NUMBERS}`, 8000);
    else this.host.flash(said);
  }

  /** Select the next (or previous) change after the caret, starting again from the top at the end. */
  private goToChange(forward: boolean, from?: number): void {
    const f = this.file!;
    const ed = f.textEd;
    const all = changesIn(ed.t.runs);
    if (!all.length) { this.host.flash(f.box ? 'There are no tracked changes here. Click outside to see the rest of the document.' : countChanges(f.t) ? 'The other tracked changes are in text boxes, table cells, notes, headers or footers: click into one to go through them.' : 'There are no tracked changes in this document.'); return; }
    const at = from ?? (forward ? ed.end : ed.start);
    const c = forward ? all.find((x) => x.start >= at) ?? all[0] : [...all].reverse().find((x) => x.end <= at) ?? all[all.length - 1];
    ed.select(c.start, c.end);
    this.revealCaret();
    const when = c.date ? new Date(c.date) : null;
    this.host.flash(`${c.kind === 'ins' ? 'Inserted' : c.kind === 'del' ? 'Deleted' : 'Formatting changed'} by ${c.author || 'unknown'}${when && !isNaN(+when) ? `, ${when.toLocaleString()}` : ''}.`, 5000);
  }

  // ---------------------------------------------------------------- text, lists, styles, tabs and the page's look

  /**
   * Tab, as in Word: at the start of a list item (or with several paragraphs picked) the level
   * or indent changes; anywhere else a tab goes in the text, up to the next tab stop.
   */
  private tabKey(shift: boolean): void {
    const ed = this.ed;
    const [a, b] = ed.selectedParas();
    const para = ed.currentPara();
    const atStart = ed.collapsed && ed.start === paraRange(ed.text, a).start;
    // (a line selected with its line break indents, as several paragraphs do: a tab would take its place)
    const lines = a !== b || ed.text.slice(ed.start, ed.end).includes('\n');
    if (shift || lines || (para.list && (atStart || !ed.collapsed))) {
      if (shift) ed.indent(-1);
      else this.indentMore();
    } else ed.type('\t');
  }

  /**
   * Increase Indent on the selected paragraphs, or on every cell dragged across. One that would leave its
   * text no room stays as it is (as an indent typed in the panel is checked); with room in none, it says so.
   */
  private indentMore(): void {
    const f = this.file;
    if (!f) return;
    const step = this.ed.indentStep;
    const room = this.panel.indentRoom(f, (p) => indentPatch(p, 1, step));
    if (!room.includes(true)) { this.host.flash('There is no room here to indent the text further.'); return; }
    const go = (ed: TextEditing) => ed.indent(1, (i) => room[i] ?? true);
    if (!this.onBlock(go)) go(this.ed);
  }

  /** The ribbon's lists of choices: Change Case, the bullet library, Multilevel List and Watermark. */
  private pickCommand(what: string, v: string): void {
    const f = this.file!;
    const ed = this.ed;
    if (what === 'case') {
      if (v === 'allcaps') ed.toggle('allCaps');
      else if (['sentence', 'lower', 'upper', 'title', 'toggle'].includes(v)) ed.changeCase(v as rt.CaseMode);
    } else if (what === 'bulletlib') {
      const bullet = v === 'default' ? undefined : BULLET_LIBRARY[Number(v)];
      ed.setItems({ list: 'bullet', bullet, cont: undefined });
    } else if (what === 'multilevel') {
      const scheme = LIST_SCHEMES.find((x) => x.id === v)?.id;
      // a scheme is for the whole list: every item of the numbered lists picked takes it
      const [a, b] = ed.selectedParas();
      const paras = fitParas(f.t.paras, paraCount(ed.text));
      const [first, last] = numberedListRange(paras, a, b);
      ed.setItems({ list: 'number', scheme: scheme || undefined, cont: undefined }, f.box ? undefined : [first, last]);
    } else if (what === 'watermark') {
      if (v === 'remove') this.setPageLook({ watermark: undefined }, 'Remove Watermark');
      else if (v === 'custom') this.thenBack(this.customWatermark());
      else if (WATERMARKS[Number(v)]) this.setPageLook({ watermark: { ...(f.t.watermark ?? defaultWatermark()), text: WATERMARKS[Number(v)] } }, 'Watermark');
    }
  }

  /** Design > Document Formatting: a theme, its fonts or colours, a style set, or paragraph spacing. */
  private design(what: string, v: string): void {
    const f = this.file;
    if (!f) return;
    if (f.box) this.stopBox();
    const t = f.t;
    const next = what === 'theme' ? setTheme(t, v) : what === 'fonts' ? setThemeFonts(t, v) : what === 'colors' ? setThemeColors(t, v)
      : what === 'styleset' ? setStyleSet(t, v) : setParaSpacing(t, v === 'default' ? null : v);
    if (next === t) return;
    f.ed.update(next, what === 'styleset' ? 'Style Set' : what === 'spacing' ? 'Paragraph Spacing' : 'Theme');
  }

  /** Design > Set as Default: new documents start with this one's theme, style set and spacing. */
  private async designDefault(): Promise<void> {
    const d = this.file?.t.design;
    const what = d ? [d.theme && `the ${d.theme} theme`, !d.theme && d.fonts && `${d.fonts} fonts`, !d.theme && d.colors && `${d.colors} colors`, d.styleSet && `the ${d.styleSet} style set`, d.spacing && `${d.spacing} spacing`].filter(Boolean).join(', ') : '';
    const got = await ask('Set as Default', [], { ok: what ? 'Set as Default' : 'Use Standard Formatting', note: what ? `New documents will start with ${what}. (Documents already made keep their own formatting.)` : 'This document uses the standard formatting, so new documents will too.' });
    if (!got) return;
    this.host.setNewDesign?.(d && Object.keys(d).length ? d : null);
    this.host.flash(what ? 'New documents will start with this design.' : 'New documents will start with the standard formatting.');
  }

  /** Change the whole document's look (watermark, page colour, page borders): one undo step. */
  private setPageLook(patch: Partial<Pick<DocText, 'watermark' | 'pageColor' | 'pageBorder'>>, label: string): void {
    const f = this.file;
    if (!f) return;
    const t = { ...f.t, ...patch };
    for (const k of ['watermark', 'pageColor', 'pageBorder'] as const) if (t[k] === undefined) delete t[k];
    // a border round every page: the sections' own borders (from a Word file) give way to it
    if ('pageBorder' in patch && !samePageBorder(patch.pageBorder, f.t.pageBorder) && t.paras.some((p) => p?.section?.pageBorder !== undefined)) {
      t.paras = t.paras.map((p) => {
        if (p?.section?.pageBorder === undefined) return p;
        const { pageBorder: _b, ...section } = p.section;
        return { ...p, section };
      });
    }
    f.ed.update(t, label);
  }

  /** Design > Watermark > Custom Watermark: the words, font, colour and layout. */
  private async customWatermark(): Promise<void> {
    const f = this.file!;
    const w: Watermark = f.t.watermark ?? defaultWatermark();
    const got = await ask('Watermark', [
      { name: 'text', label: 'Text', value: w.text, suggestions: WATERMARKS },
      { name: 'font', label: 'Font', value: w.font, suggestions: ['Calibri', 'Arial', 'Times New Roman', 'Inter', 'IBM Plex Sans'] },
      { name: 'color', label: 'Color', value: w.color, type: 'color' },
      { name: 'layout', label: 'Layout', value: w.layout, options: [{ value: 'diagonal', label: 'Diagonal' }, { value: 'horizontal', label: 'Horizontal' }] },
      { name: 'faded', label: 'Semitransparent', value: String(w.faded), type: 'checkbox' },
    ], { ok: 'Apply', note: 'Text across every page, behind the body content. Saved in Word files as a native watermark, so Word displays and edits it too.' });
    this.focus();
    if (!got || this.file !== f) return;
    if (!got.text.trim()) { this.setPageLook({ watermark: undefined }, 'Remove Watermark'); return; }
    this.setPageLook({ watermark: { text: got.text.trim(), font: got.font.trim() || 'Calibri', color: got.color || '#c0c0c0', layout: got.layout === 'horizontal' ? 'horizontal' : 'diagonal', faded: got.faded === 'true' } }, 'Watermark');
  }

  /** Design > Page Borders: a line round every page. */
  private async pageBorders(): Promise<void> {
    const f = this.file!;
    const b: PageBorder = f.t.pageBorder ?? defaultPageBorder();
    const got = await ask('Page Borders', [
      { name: 'on', label: 'A border around every page', value: String(!!f.t.pageBorder), type: 'checkbox' },
      { name: 'style', label: 'Style', value: b.style, options: [{ value: 'single', label: 'Single line' }, { value: 'double', label: 'Double line' }, { value: 'thick', label: 'Thick and thin' }, { value: 'dotted', label: 'Dotted' }, { value: 'dashed', label: 'Dashed' }] },
      { name: 'width', label: 'Width', value: String(b.width), unit: 'pt', options: ['0.25', '0.5', '0.75', '1', '1.5', '2.25', '3', '4.5', '6'].map((x) => ({ value: x, label: `${x} pt` })) },
      { name: 'color', label: 'Color', value: b.color, type: 'color' },
      { name: 'from', label: 'Measure from', value: b.from, options: [{ value: 'page', label: 'Edge of page' }, { value: 'text', label: 'Text' }] },
      { name: 'space', label: 'Distance', value: String(b.space), unit: 'pt', type: 'number' },
    ], { ok: 'Apply', note: 'Saved in Word files as a native page border. From the edge of the page, Word allows up to 31 pt; from the text, up to 31 pt outside the margins.' });
    this.focus();
    if (!got || this.file !== f) return;
    if (got.on !== 'true') { this.setPageLook({ pageBorder: undefined }, 'Page Borders'); return; }
    const style = (['single', 'double', 'thick', 'dotted', 'dashed'] as const).find((x) => x === got.style) ?? 'single';
    const space = Math.max(0, Math.min(31, Number(got.space) || 0));
    this.setPageLook({ pageBorder: { style, width: Math.max(0.25, Math.min(6, Number(got.width) || 0.5)), color: got.color || '#000000', from: got.from === 'text' ? 'text' : 'page', space } }, 'Page Borders');
  }

  /** Paragraph > Tabs: the tab stops of the selected paragraphs, in Word's Tabs window (G5-09). */
  private async tabsDialog(): Promise<void> {
    const f = this.file!;
    const ed = this.ed;
    const got = await editTabs(ed.currentPara().tabs ?? [], defaultTabOf(f.t));
    this.focus();
    if (!got || this.file !== f) return;
    const stops = { tabs: got.stops.length ? got.stops : undefined };
    // (of every cell dragged across; the document's new default is part of the same step of Undo)
    const cells = this.onBlock((x) => x.setSelectedParas(stops, 'tabs'));
    if (got.defaultTab === defaultTabOf(f.t)) { if (!cells) ed.setSelectedParas(stops, 'tabs'); return; }
    const withDefault = (t: DocText): DocText => {
      const out = { ...t };
      if (Math.abs(got.defaultTab - DEFAULT_TAB) < 1e-6) delete out.defaultTab; else out.defaultTab = got.defaultTab;
      return out;
    };
    if (cells) { f.ed.update(withDefault(f.t), null); return; }
    const b = f.box;
    if (!b || ed !== b.ed) {
      // in the document's text: the paragraphs' stops, then the default in the same step of Undo
      // (that step was made, or held when the stops didn't change)
      ed.setSelectedParas(stops, 'tabs');
      f.ed.update(withDefault(f.t), null);
      return;
    }
    // in a text box, note, cell or header: the box's typing so far is closed as its own step, and the
    // box's stops and the document's default go in as one step of the document's Undo (the box's own
    // Undo doesn't hold the document's default); the box is then opened again where it was
    const [pa, pb] = ed.wholeSelected();
    const paras = fitParas(ed.t.paras, paraCount(ed.text)).map((p, i) => (i < pa || i > pb ? p : cleanPara({ ...p, ...stops })));
    const runs = ed.t.runs;
    const { id, cell, hf } = b;
    const { anchor, focus } = ed;
    const made = b.made;
    this.stopBox();
    const t = made({ runs, paras }) ?? f.t;
    f.ed.update(withDefault(t), 'tabs');
    // (a header or footer is left: opening it again would be a step of its own)
    if (hf) { this.changed('selection'); return; }
    const again = cell ? this.startCell(id, cell.r, cell.c) : this.startBox(id);
    if (again && f.box) f.box.ed.select(anchor, focus);
  }

  /** View > Ruler on or off (remembered). */
  private setRuler(on: boolean): void {
    docRulerPrefs.shown = on;
    docRulerPrefs.changed?.();
    this.showRuler();
    this.focus();
  }

  /** The Units setting changed: the ruler, the ribbon's boxes and the panel show lengths in it. */
  unitsChanged(): void {
    this.showRuler();
    if (this.file) { this.updateRibbon(); this.panel.update(); }
  }

  /** Show the ruler as the settings say (not in Read Mode, which has no editing). */
  showRuler(): void {
    const on = docRulerPrefs.shown && !!this.file && this.file.view.kind !== 'read';
    this.ruler.shown = on;
    for (const b of this.ribbon.querySelectorAll<HTMLElement>('[data-doc="view-ruler"]')) { if (b instanceof HTMLInputElement) b.checked = docRulerPrefs.shown; else b.setAttribute('aria-pressed', String(docRulerPrefs.shown)); }
  }

  /** Where the paragraph the caret is in sits on screen, for the ruler (none while typing in a text box or cell). */
  private rulerGeometry(): RulerGeometry | null {
    const f = this.file;
    return !f || f.box ? null : rulerGeometryOf(f, this.view);
  }

  /** The Styles pane's character styles: the selection (or the word at the caret) in one, or out of them all (null). */
  private applyCharStyle(id: string | null): void {
    const f = this.file;
    if (!f || f.box) return;
    const ed = this.ed;
    let a = ed.start, b = ed.end;
    if (a === b) {
      // (with accents typed after a letter, and soft hyphens and joiners within it; one after anything else is no word)
      const w = /[\p{L}\p{N}\p{M}\u00ad\u200c\u200d\u2060]/u, mark = /[\p{M}\u00ad\u200c\u200d\u2060]/u;
      // (by whole characters: 𝑥 is two code units)
      const next = (k: number): string => String.fromCodePoint(ed.text.codePointAt(k) ?? 32);
      for (let c = charBefore(ed.text, a); w.test(c); c = charBefore(ed.text, a)) a -= c.length;
      // bounded: each step takes a character of the text
      while (b < ed.text.length && w.test(next(b))) b += next(b).length;
      // bounded: each step takes a character of the word
      while (a < b && mark.test(next(a))) a += next(a).length;
    }
    if (a === b) { this.host.flash('Select the text to apply the character style to first.'); return; }
    ed.update(id ? applyCharStyle(f.t, a, b, id) : clearCharStyle(f.t, a, b), id ? 'Character Style' : 'Clear Character Style');
    this.focus();
  }

  /** Styles pane > New Style: a paragraph style from the paragraph the caret is in, or a character style from the words picked. */
  private async newStyle(): Promise<void> {
    const f = this.file;
    if (!f || f.box) return;
    const ed = this.ed;
    const got = await ask('New Style', [
      { name: 'name', label: 'Name', value: '' , placeholder: 'Experimental heading' },
      { name: 'kind', label: 'Style type', value: ed.collapsed ? 'para' : 'char', options: [{ value: 'para', label: 'Paragraph (the whole paragraph’s formatting and spacing)' }, { value: 'char', label: 'Character (formatting of the selected text)' }] },
    ], { ok: 'Create Style', note: 'The new style takes the formatting of the text the cursor is in, and is given to it. Change it later with Modify; every paragraph or word in it follows.' });
    this.focus();
    if (!got || this.file !== f || !got.name.trim()) return;
    const look = ed.currentStyle();
    const [a] = ed.selectedParas();
    const made = got.kind === 'char' ? newCharStyle(f.t, got.name, ed.start, ed.end, look, ed.currentPara()) : newParaStyle(f.t, got.name, a, look);
    if (!ed.update(made.t, 'New Style')) return;
    this.host.flash(`Made the style “${got.name.trim()}”. It is saved with the document, and in Word files as a Word style.`);
  }

  /** Styles pane > Modify: a paragraph style in the Style box; a character style here. */
  private async modifyStyle(kind: 'para' | 'char', id: string): Promise<void> {
    const f = this.file;
    if (!f) return;
    if (kind === 'para') {
      // the Style box changes the caret's paragraph style: put the caret in one of its paragraphs first, if any
      const paras = fitParas(f.t.paras, paraCount(rt.plainText(f.t.runs)));
      const cur = (this.ed.currentPara().style ?? 'Normal') === id;
      const at = cur ? -1 : paras.findIndex((p) => (p.style ?? 'Normal') === id);
      if (!cur && at < 0) { this.host.flash('Apply this style to a paragraph first (click it in the list), then use Modify to change its formatting.'); return; }
      if (at >= 0) f.ed.setCaret(paraRange(f.ed.text, at).start);
      this.panel.open('style', this.ribbonButton('styles-pane'));
      return;
    }
    const s: CharStyle = charStylesOf(f.t)[id];
    if (!s) return;
    const yesNo = (v: boolean | undefined) => (v === undefined ? 'same' : v ? 'on' : 'off');
    const tri = [{ value: 'same', label: 'As the paragraph' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }];
    const got = await ask(`Modify Style: ${s.name}`, [
      { name: 'name', label: 'Name', value: s.name },
      { name: 'font', label: 'Font', value: s.font ?? '', placeholder: 'As the paragraph' },
      { name: 'size', label: 'Size', value: s.size ? String(s.size) : '', unit: 'pt', placeholder: 'As the paragraph' },
      { name: 'bold', label: 'Bold', value: yesNo(s.bold), options: tri },
      { name: 'italic', label: 'Italic', value: yesNo(s.italic), options: tri },
      { name: 'underline', label: 'Underline', value: String(!!s.underline), type: 'checkbox' },
      { name: 'smallCaps', label: 'Small caps', value: String(!!s.smallCaps), type: 'checkbox' },
      { name: 'colorOn', label: 'Custom color', value: String(!!s.color), type: 'checkbox' },
      { name: 'color', label: 'Color', value: s.color ?? '#000000', type: 'color' },
    ], { ok: 'Save', note: 'All text using this style updates automatically (except manually formatted text).' });
    this.focus();
    if (!got || this.file !== f) return;
    const tv = (v: string) => (v === 'on' ? true : v === 'off' ? false : undefined);
    // (and what the dialog doesn't show: the style it is based on, its theme colour and font)
    const next: CharStyle = { id: s.id, name: got.name.trim() || s.name, custom: s.custom, ...(s.basedOn ? { basedOn: s.basedOn } : {}), ...(s.own ? { own: s.own } : {}), ...(s.wth ? { wth: s.wth } : {}) };
    if (got.font.trim()) next.font = got.font.trim();
    const size = Number(got.size);
    if (got.size.trim() && size > 0) next.size = size;
    const bold = tv(got.bold), italic = tv(got.italic);
    if (bold !== undefined) next.bold = bold;
    if (italic !== undefined) next.italic = italic;
    if (got.underline === 'true') { next.underline = true; if (s.ukind) next.ukind = s.ukind; }
    if (got.smallCaps === 'true') next.smallCaps = true;
    if (s.allCaps) next.allCaps = true;
    if (s.strike) next.strike = true;
    if (s.strike && s.dstrike) next.dstrike = true;
    if (got.colorOn === 'true') next.color = got.color;
    this.styleChange(() => f.ed.update(changeCharStyle(f.t, next), 'Change Style'));
  }

  /** Styles pane > Delete (only styles made here). */
  private removeStyle(_kind: 'para' | 'char', id: string): void {
    const f = this.file;
    if (!f) return;
    const next = deleteStyle(f.t, id);
    if (next === f.t) { this.host.flash('Only styles you made can be deleted (the standard ones can be changed with Modify).'); return; }
    this.styleChange(() => f.ed.update(deleteStyle(f.t, id), 'Delete Style'));
  }

  // ---------------------------------------------------------------- the ribbon

  private wireRibbon(): void {
    const r = this.ribbon;
    // tabs: Home, Insert, Layout, References
    for (const b of r.querySelectorAll<HTMLButtonElement>('[data-doc-tab]')) {
      b.addEventListener('click', () => {
        for (const x of r.querySelectorAll<HTMLButtonElement>('[data-doc-tab]')) x.setAttribute('aria-selected', String(x === b));
        for (const p of r.querySelectorAll<HTMLElement>('[data-doc-panel]')) p.hidden = p.dataset.docPanel !== b.dataset.docTab;
        this.focus();
      });
    }
    r.addEventListener('mousedown', (e) => {
      // buttons keep the caret where it is
      if ((e.target as HTMLElement).closest('button')) e.preventDefault();
    });
    // laptop bench: pointing at Rotate ▾ in the Arrange group dropped down from a narrow ribbon opens
    // its menu, as a submenu does; and with one menu open, pointing at another's button opens that
    // one instead, as a menu bar does
    r.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-doc][aria-haspopup]');
      if (!b || !this.ribbonMenus(b)[b.dataset.doc!]) return;
      const open = !!document.querySelector('.popup-menu');
      const from = open ? this.ribbonMenuFrom : null;
      if (from === b || (!from && !b.closest('.rb-popped'))) return;
      dismissPopupMenu();
      this.ribbonMenu(b.dataset.doc!, b);
    });
    // the View tab's Show boxes (Ruler, Navigation Pane) are checkboxes, as in Word
    r.addEventListener('change', (e) => {
      const box = e.target as HTMLInputElement;
      if (box.type === 'checkbox' && box.dataset.doc) { this.run(box.dataset.doc); this.focus(); }
    });
    r.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-doc]');
      if (!b) return;
      const cmd = b.dataset.doc!;
      const box = /^box-(para|style|page|hf)$/.exec(cmd);
      if (box) { this.panel.open(box[1] as DocBoxKey, b); return; }
      if (this.ribbonMenu(cmd, b)) return;
      if (cmd === 'table-styles' || cmd === 'table-borders') {
        const br = b.getBoundingClientRect();
        if (cmd === 'table-styles') this.tables.styleGallery(br.left, br.bottom + 2);
        else this.tables.bordersMenu(br.left, br.bottom + 2);
        return;
      }
      if (!this.run(cmd)) this.host.command(cmd);
    });
    // Design's galleries, from the themes and style sets
    const fill = (id: string, names: string[], extra: [string, string][] = []) => {
      const sel = r.querySelector<HTMLSelectElement>(id);
      if (!sel) return;
      for (const [v, label] of [...extra, ...names.map((n): [string, string] => [n, n])]) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = label;
        if (!v) o.hidden = true;
        sel.append(o);
      }
    };
    fill('#doc-theme', THEMES.map((x) => x.name), [['', 'Mixed']]);
    fill('#doc-styleset', STYLE_SETS.map((x) => x.name));
    fill('#doc-theme-colors', THEME_COLORS.map((x) => x.name), [['', 'Theme\'s']]);
    fill('#doc-theme-fonts', THEME_FONTS.map((x) => x.name), [['', 'Theme\'s']]);
    fill('#doc-para-spacing', PARA_SPACINGS.map((x) => x.name), [['default', 'Style Set\'s']]);
    for (const o of r.querySelectorAll<HTMLOptionElement>('#doc-styleset option')) o.title = STYLE_SETS.find((x) => x.name === o.value)?.description ?? '';
    for (const o of r.querySelectorAll<HTMLOptionElement>('#doc-theme-fonts option')) { const tf = THEME_FONTS.find((x) => x.name === o.value); if (tf) o.textContent = `${tf.name} (${tf.heading}${tf.body !== tf.heading ? ` / ${tf.body}` : ''})`; }
    // selects that run a command: margins, paper, orientation, page numbers
    for (const sel of r.querySelectorAll<HTMLSelectElement>('select[data-doc-prefix]')) {
      sel.addEventListener('change', () => { const v = sel.value; this.run(`${sel.dataset.docPrefix}-${v}`); if (v !== 'custom' && v !== 'more') this.focus(); });
    }
    // Outlining: the paragraph's level, the levels shown, and how body text shows
    const level = r.querySelector<HTMLSelectElement>('#doc-outline-level')!;
    level.addEventListener('change', () => { this.setOutlineLevel(Number(level.value)); this.focus(); });
    const show = r.querySelector<HTMLSelectElement>('#doc-outline-show')!;
    show.addEventListener('change', () => { this.run(show.value === '0' ? 'outline-all' : `outline-level-${show.value}`); this.focus(); });
    r.querySelector<HTMLInputElement>('#doc-outline-format')!.addEventListener('change', () => { this.run('outline-format'); this.focus(); });
    r.querySelector<HTMLInputElement>('#doc-outline-first')!.addEventListener('change', () => { this.run('outline-first'); this.focus(); });
    // Header & Footer: its options and where the header and footer sit
    r.querySelector<HTMLInputElement>('#doc-hf-first')!.addEventListener('change', () => { this.run('hf-first'); this.focus(); });
    r.querySelector<HTMLInputElement>('#doc-hf-oddeven')!.addEventListener('change', () => { this.run('hf-odd-even'); this.focus(); });
    r.querySelector<HTMLInputElement>('#doc-hf-showtext')!.addEventListener('change', () => { this.run('hf-show-text'); this.focus(); });
    // zoom and the views, under the pages; turning the pages in Read Mode
    for (const b of document.querySelectorAll<HTMLButtonElement>('#doc-statusbar [data-doc], #doc-readbar [data-doc]')) {
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => this.run(b.dataset.doc!));
    }
    const font = r.querySelector<HTMLInputElement>('#doc-font')!;
    const size = r.querySelector<HTMLInputElement>('#doc-size')!;
    const colour = r.querySelector<HTMLInputElement>('#doc-colour')!;
    const go = (el: HTMLInputElement, f: () => void) => {
      // (the value when the box was clicked into, or last applied: Escape puts it back before leaving,
      // and a change event with the box as it was applies nothing, so neither what was typed nor the
      // shown value is put on the selection then, and Enter applies once)
      let before = el.value;
      // (once the box is left it shows what the document has: text that could not be applied doesn't stay in it)
      const leave = () => { this.focus(); if (this.file) this.updateRibbon(); };
      // (a change made by Tab or a click on another box comes as this one loses the focus: the other one keeps it)
      let left = false;
      el.addEventListener('focus', () => { before = el.value; left = false; });
      el.addEventListener('change', () => {
        if (el.value !== before) { before = el.value; f(); }
        if (document.activeElement === el) leave();
        else { left = true; if (this.file) this.updateRibbon(); }
      });
      el.addEventListener('blur', (e) => { if (left && !e.relatedTarget) this.focus(); left = false; });
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); before = el.value; f(); leave(); }
        if (e.key === 'Escape') { e.preventDefault(); el.value = before; this.focus(); }
      });
    };
    // Header & Footer: how far the header and footer sit from the page's edges
    for (const [id, key] of [['#doc-hf-top', 'header'], ['#doc-hf-bottom', 'footer']] as const) {
      const el = r.querySelector<HTMLInputElement>(id)!;
      go(el, () => {
        if (!this.file) return;
        const n = this.lengthIn(el, (t) => parseLength(t, lengthUnit()));
        const sec = this.pageSection(), pg = sec.page;
        if (n !== null && n >= 0 && Math.abs(n - pg[key]) >= 0.01) this.setSection({ page: { ...pg, [key]: n } }, key === 'header' ? 'Header from Top' : 'Footer from Bottom', sec.index);
      });
    }
    go(font, () => { if (font.value.trim() && this.file) this.setTextStyle({ font: font.value.trim() }); });
    go(size, () => { const v = Number(size.value); if (v > 0 && v <= 1638 && this.file) this.setTextStyle({ size: v }); });
    colour.addEventListener('change', () => { if (this.file) this.setTextStyle({ color: colour.value.toLowerCase() === '#000000' ? undefined : colour.value }); this.focus(); });
    const shading = r.querySelector<HTMLInputElement>('#doc-shading');
    shading?.addEventListener('change', () => { this.paragraphs.shade(shading.value); });
    const pageCol = r.querySelector<HTMLInputElement>('#doc-page-colour')!;
    pageCol.addEventListener('change', () => { this.setPageLook({ pageColor: pageCol.value.toLowerCase() === '#ffffff' ? undefined : pageCol.value }, 'Page Color'); this.focus(); });
    // Layout > Paragraph: indents (inches or centimeters) and spacing (points); any unit can be typed
    const para = (id: string, unit: 'in' | 'pt', patch: (n: number) => Partial<ParaStyle>) => {
      const el = r.querySelector<HTMLInputElement>(id)!;
      go(el, () => {
        const n = this.lengthIn(el, (t) => fieldLength(t, unit === 'in' ? lengthUnit() : unit));
        // (the box goes back to what the paragraph has)
        const back = () => { el.blur(); this.updateRibbon(); };
        if (n === null || !this.file) { back(); return; }
        const change = patch(unit === 'in' ? n : Math.max(0, n));
        // (as the side panel: an indent that leaves the text no room is not taken)
        if (unit === 'in' && !this.panel.indentsOk(this.file, change)) { back(); return; }
        const set = (ed: TextEditing) => ed.setSelectedParas(change, unit === 'in' ? 'indent' : 'spacing');
        if (!this.onBlock(set)) set(this.ed);
      });
    };
    para('#doc-ind-left', 'in', (n) => ({ indent: n || undefined }));
    para('#doc-ind-right', 'in', (n) => ({ indentRight: n || undefined }));
    para('#doc-sp-before', 'pt', (n) => ({ spaceBefore: n }));
    para('#doc-sp-after', 'pt', (n) => ({ spaceAfter: n }));
    // the Table tab: heading rows, shading and column width
    const head = r.querySelector<HTMLInputElement>('#doc-tbl-head')!;
    go(head, () => {
      const tg = this.tableTarget();
      const n = Math.round(Number(head.value));
      if (tg && Number.isFinite(n)) this.setTable(tg.id, { ...tg.t, head: Math.max(0, Math.min(tg.t.rows.length, n)) }, 'Header Rows');
    });
    // Table Design: the style options, and the pen the borders are drawn with
    for (const box of r.querySelectorAll<HTMLInputElement>('[data-tbl-look]')) {
      box.addEventListener('change', () => { this.tables.toggleLook(box.dataset.tblLook as keyof TableLook); this.focus(); });
    }
    wirePen(this.penControls(), this.tables, () => this.focus());
    const shade = r.querySelector<HTMLInputElement>('#doc-tbl-shade')!;
    shade.addEventListener('change', () => { this.shade(shade.value.toLowerCase() === '#ffffff' ? undefined : shade.value); this.focus(); });
    const width = r.querySelector<HTMLInputElement>('#doc-tbl-width')!;
    go(width, () => { const n = this.lengthIn(width, (t) => parseLength(t, lengthUnit())); if (n !== null) this.setColumnWidthOf(n); });
    const lineSel = r.querySelector<HTMLSelectElement>('#doc-line')!;
    lineSel.addEventListener('change', () => {
      if (lineSel.value === 'more') { this.panel.open('para', lineSel, 'p-rule'); this.updateRibbon(); return; }
      const v = Number(lineSel.value);
      const set = (ed: TextEditing) => ed.setSelectedParas({ line: Math.abs(v - 1) < 1e-6 ? undefined : v, linePt: undefined, lineRule: undefined }, 'spacing');
      if (this.file && v > 0 && !this.onBlock(set)) set(this.ed);
      this.focus();
    });
  }

  /** What each of the ribbon's length boxes was last given to show: the text, and the length in points it was rounded from. */
  private shownLengths = new WeakMap<HTMLInputElement, { text: string; pt: number }>();

  private showLengthIn(el: HTMLInputElement, pt: number, text: string): void {
    el.value = text;
    this.shownLengths.set(el, { text, pt });
  }

  private showNoLength(el: HTMLInputElement): void {
    el.value = '';
    this.shownLengths.delete(el);
  }

  /** The length in a ribbon box, in points: the one shown when its text is as it was (Enter with nothing typed), not that text read back, which is rounded. */
  private lengthIn(el: HTMLInputElement, read: (text: string) => number | null): number | null {
    const was = this.shownLengths.get(el);
    return was?.text === el.value ? was.pt : read(el.value);
  }

  /** The Table tab's Borders group: the pen the borders are drawn with. */
  private penControls(): PenControls {
    return penControlsIn(this.ribbon, (k) => `#doc-pen-${k === 'color' ? 'colour' : k}`);
  }

  private statusZoom: StatusZoom | null = null;

  private showZoom(): void {
    // the status bar's slider, percent and Page Width (built on first use)
    if (!this.statusZoom) {
      const bar = document.querySelector<HTMLElement>('#doc-statusbar');
      if (!bar) return;
      this.statusZoom = statusZoom({
        get: () => (this.view.zoom / ACTUAL) * 100,
        set: (pct) => this.view.setZoom((pct / 100) * ACTUAL),
        fit: { label: 'Page Width', icon: FIT_WIDTH_ICON, run: () => this.view.fitWidth() },
        refocus: () => this.focus(),
        min: 10, max: 400,
      });
      bar.append(this.statusZoom.el);
    }
    this.statusZoom.show();
  }

  private updateRibbon(): void {
    const f = this.file;
    if (!f) return;
    const ed = f.textEd;
    const s = ed.currentStyle();
    if (this.fontBox?.open) this.fontBox.refresh();
    const para = ed.currentPara();
    const st = f.box ? styleOf(f.t, {}) : styleOf(f.t, para);
    const press = (cmd: string, on: boolean) => {
      for (const b of this.ribbon.querySelectorAll<HTMLElement>(`[data-doc="${cssEscape(cmd)}"]`)) { if (b instanceof HTMLInputElement) b.checked = on; else b.setAttribute('aria-pressed', String(on)); }
    };
    press('doc-bold', !!s.bold);
    press('doc-italic', !!s.italic);
    press('doc-underline', !!s.underline);
    press('doc-sub', !!s.sub);
    press('doc-sup', !!s.sup);
    press('doc-formula', !!s.formula);
    press('doc-strike', !!s.strike);
    press('doc-small-caps', !!s.smallCaps);
    press('doc-highlight', !!s.highlight);
    const align = para.align ?? 'left';
    press('doc-align-left', align === 'left');
    press('doc-align-center', align === 'center');
    press('doc-align-right', align === 'right');
    press('doc-justify', align === 'justify');
    press('doc-bullets', para.list === 'bullet');
    press('doc-numbering', para.list === 'number');
    const ids: Record<string, string> = { Normal: 'style-normal', Title: 'style-title', Heading1: 'style-h1', Heading2: 'style-h2', Heading3: 'style-h3', Caption: 'style-caption' };
    for (const [id, cmd] of Object.entries(ids)) press(cmd, st.id === id);
    const active = document.activeElement;
    const font = this.ribbon.querySelector<HTMLInputElement>('#doc-font')!;
    const size = this.ribbon.querySelector<HTMLInputElement>('#doc-size')!;
    const colour = this.ribbon.querySelector<HTMLInputElement>('#doc-colour')!;
    const lineSel = this.ribbon.querySelector<HTMLSelectElement>('#doc-line')!;
    if (active !== font) font.value = s.font ?? '';
    if (active !== size) size.value = s.size !== undefined ? String(Math.round(s.size * 100) / 100) : '';
    if (active !== colour) colour.value = s.color ?? '#000000';
    // (lists and boxes are empty when the paragraphs picked differ, so that Enter with nothing typed changes none)
    const picked = this.pickedParas();
    if (active !== lineSel) {
      const lineOf = (p: ParaStyle) => (p.linePt ? '' : String(p.line ?? 1)), v = picked.some((p) => lineOf(p) !== lineOf(para)) ? '' : lineOf(para);
      lineSel.value = [...lineSel.options].some((o) => o.value === v) ? v : '';
    }
    // Layout > Paragraph: indents and spacing
    for (const [id, key] of [['#doc-ind-left', 'indent'], ['#doc-ind-right', 'indentRight'], ['#doc-sp-before', 'spaceBefore'], ['#doc-sp-after', 'spaceAfter']] as const) {
      const el = this.ribbon.querySelector<HTMLInputElement>(id), v = para[key] ?? 0;
      if (el && el !== active && picked.some((p) => Math.abs((p[key] ?? 0) - v) >= 0.01)) this.showNoLength(el);
      else if (el && el !== active) this.showLengthIn(el, v, showLength(v, id.includes('ind') ? lengthUnit() : 'pt'));
    }
    const pick = (id: string, v: string) => {
      const el = this.ribbon.querySelector<HTMLSelectElement>(id);
      if (el && el !== active) el.value = [...el.options].some((o) => o.value === v) ? v : 'other';
    };
    const sec = this.pageSection();
    const pg = sec.page;
    const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
    const margins = Object.entries({ normal: [1, 1], narrow: [0.5, 0.5], moderate: [1, 0.75], wide: [1, 2] })
      .find(([, [tb, lr]]) => near(pg.top, tb * INCH) && near(pg.bottom, tb * INCH) && near(pg.left, lr * INCH) && near(pg.right, lr * INCH));
    pick('#doc-margins', margins?.[0] ?? 'other');
    const rmCover = this.ribbon.querySelector<HTMLOptionElement>('#doc-cover option[value="remove"]');
    if (rmCover) rmCover.disabled = !this.file || !coverParas(this.file.t);
    const short = Math.min(pg.w, pg.h), long = Math.max(pg.w, pg.h);
    pick('#doc-paper', near(short, LETTER.w) && near(long, LETTER.h) ? 'letter' : near(short, A4.w) && near(long, A4.h) ? 'a4' : 'other');
    pick('#doc-orient', pg.w > pg.h ? 'landscape' : 'portrait');
    pick('#doc-numbers', sec.hf.numbers);
    pick('#doc-columns', String(pg.cols ?? 1));
    press('numbers-s', sec.hf.prefix === 'S');
    const breaks = this.ribbon.querySelector<HTMLSelectElement>('#doc-breaks');
    if (breaks && breaks !== active) breaks.value = '';
    // the lists of choices show their name again after a choice
    for (const id of ['#doc-case', '#doc-bulletlib', '#doc-multilevel']) {
      const el = this.ribbon.querySelector<HTMLSelectElement>(id);
      if (el && el !== active) el.value = '';
    }
    const wm = f.t.watermark;
    const wmAt = wm ? WATERMARKS.indexOf(wm.text) : -1;
    pick('#doc-watermark', !wm ? '' : wmAt >= 0 ? String(wmAt) : 'other');
    const pageCol = this.ribbon.querySelector<HTMLInputElement>('#doc-page-colour');
    if (pageCol && pageCol !== active) pageCol.value = f.t.pageColor ?? '#ffffff';
    pick('#doc-linenums', sec.lines?.restart ?? 'none');
    pick('#doc-hyphen', f.t.hyphen?.auto ? 'auto' : 'none');
    press('track-changes', !!f.t.track);
    pick('#doc-markup', f.review.mode);
    const des = f.t.design ?? {};
    pick('#doc-theme', des.theme ?? (des.fonts || des.colors ? '' : 'Journal'));
    pick('#doc-styleset', des.styleSet ?? 'Journal');
    pick('#doc-theme-fonts', des.fonts ?? '');
    pick('#doc-theme-colors', des.colors ?? '');
    pick('#doc-para-spacing', des.spacing ?? 'default');
    press('restrict-editing', !!f.t.protect);
    press('show-comments', this.comments.shown);
    const fig = this.pickedObject() ?? (f.box && !f.box.hf ? f.box.id : null);
    const wrapSel = this.ribbon.querySelector<HTMLSelectElement>('#doc-wrap');
    if (wrapSel) {
      const stays = this.placeRefused(), fly = wrapSel.closest<HTMLElement>('.rb-fly');
      wrapSel.disabled = fig === null || !!stays;
      // (on the list itself: its gallery button takes the tooltip from there)
      const tip = wrapSel.dataset.tip ??= fly?.querySelector<HTMLElement>('.rb-fly-btn')?.title ?? fly?.title ?? '';
      wrapSel.title = stays ? `${stays}\n\n${tip}` : tip;
      pick('#doc-wrap', fig === null ? 'inline' : floatOf(f.t.objects[fig])?.wrap ?? 'inline');
      const inl = wrapSel.querySelector<HTMLOptionElement>('option[value="inline"]');
      if (inl) inl.disabled = fig !== null && f.t.objects[fig]?.kind === 'textbox';
    }
    // the Header & Footer tab shows while a header or footer is typed into
    const hfTab = this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="hf"]');
    if (hfTab) {
      const on = !!f.box?.hf;
      hfTab.hidden = !on;
      if (!on && hfTab.getAttribute('aria-selected') === 'true') this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="home"]')?.click();
      if (on) {
        const hs = sec.hf;
        const box = (id: string, v: boolean) => { const el = this.ribbon.querySelector<HTMLInputElement>(id); if (el) el.checked = v; };
        // (a linked section's own Different First Page: its page's header and footer)
        box('#doc-hf-first', !!(f.layout().pages[f.box!.hf!.page]?.hf ?? hs).firstPage);
        box('#doc-hf-oddeven', hasOddEven(f.t));
        box('#doc-hf-showtext', this.hfShowText);
        const own = f.layout().pages[f.box!.hf!.page]?.section ?? 0;
        press('hf-link', own > 0 && !!sectionsOf(f.t)[own]?.linked);
        for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-doc="hf-link"]')) b.disabled = own === 0;
        for (const [id, v] of [['#doc-hf-top', pg.header], ['#doc-hf-bottom', pg.footer]] as const) {
          const el = this.ribbon.querySelector<HTMLInputElement>(id);
          if (el && el !== active) this.showLengthIn(el, v, lengthUnit() === 'in' ? `${showLength(v, 'in')}"` : `${showLength(v, 'cm')} cm`);
        }
      }
    }
    // the Table tab shows while the caret is in a table (or a table is picked)
    const tg = this.tableTarget();
    // Picture Format, while a picture is picked (as in Word); the chemistry bar's Make Editable with it
    const pickedId = this.pickedObject();
    const pickedObj = pickedId !== null ? f.t.objects[pickedId] : undefined;
    const picTab = this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="picture"]');
    if (picTab) {
      picTab.hidden = !canMakeEditable(pickedObj);
      if (picTab.hidden && picTab.getAttribute('aria-selected') === 'true') this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="home"]')?.click();
    }
    document.body.classList.toggle('doc-picture-picked', canMakeEditable(pickedObj));
    document.body.classList.toggle('doc-from-picture', pickedObj?.kind === 'drawing' && !!pickedObj.fromPicture);
    // the card comparing with the original stays while its structure is picked, as it is
    if (this.compareCard && (this.compareCard.id !== pickedId || this.file?.t.objects[this.compareCard.id]?.kind !== 'drawing')) this.closeCompare();
    const tabBtn = this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="table"]');
    if (tabBtn) {
      tabBtn.hidden = !tg && !this.keepTableTab;
      if (!tg && !this.keepTableTab && tabBtn.getAttribute('aria-selected') === 'true') this.ribbon.querySelector<HTMLButtonElement>('[data-doc-tab="home"]')?.click();
    }
    if (tg) {
      pick('#doc-tbl-lines', tg.t.lines);
      const head = this.ribbon.querySelector<HTMLInputElement>('#doc-tbl-head');
      if (head && head !== active) head.value = String(tg.t.head);
      const w = this.ribbon.querySelector<HTMLInputElement>('#doc-tbl-width');
      if (w && w !== active) {
        const cw = f.box?.cell ? tg.t.cols[tg.c] : tg.t.cols[0];
        // (a whole table picked whose columns differ: empty, so that Enter with nothing typed changes none)
        if (!f.box?.cell && tg.t.cols.some((x) => Math.abs(x - cw) >= 0.01)) this.showNoLength(w);
        else this.showLengthIn(w, cw, showLength(cw, lengthUnit()));
      }
      const shade = this.ribbon.querySelector<HTMLInputElement>('#doc-tbl-shade');
      if (shade && shade !== active) shade.value = tg.t.rows[tg.r]?.[tg.c]?.fill ?? '#ffffff';
      const al = tg.t.rows[tg.r]?.[tg.c]?.align ?? tg.t.align?.[tg.c] ?? 'left';
      for (const a of ['left', 'center', 'right']) press(`table-align-${a}`, al === a);
      const v = tg.t.rows[tg.r]?.[tg.c]?.valign ?? 'top';
      for (const a of ['top', 'center', 'bottom']) press(`table-valign-${a}`, v === a);
      // the style's options: off for a table with no style (they change nothing there)
      const look = lookOfTable(tg.t);
      for (const box of this.ribbon.querySelectorAll<HTMLInputElement>('[data-tbl-look]')) {
        const k = box.dataset.tblLook as keyof TableLook;
        box.checked = k === 'header' ? look.header && (tg.t.head > 0 || !!tg.t.style) : look[k];
        box.disabled = !tg.t.style && k !== 'header';
      }
    }
    paintCanRun(this.ribbon.querySelectorAll<HTMLButtonElement>('button[data-doc]'), 'doc', (c) => this.cannotRun(c));
    press('table-painter', this.tables.painting);
    press('table-gridlines', this.view.gridlines);
    press('show-marks', this.view.showMarks);
    press('nav-pane', this.nav.open);
    showPen(this.penControls(), this.tables.pen);
    this.showZoom();
    this.updateStatus();
  }

  /**
   * The status bar's word count, and the text it counted: counted again only when the text has
   * changed, and then once the typing stops (in a long document a count takes a while).
   */
  private words: { f: DocFile; t: DocText; view: ReviewView; text: string; n: number } | null = null;
  private wordTimer = 0;

  /** The words of the selection last counted, so a caret or view change that keeps it isn't counted again. */
  private pickedCount: { t: unknown; start: number; end: number; view: ReviewView; n: number | null } | null = null;
  private pickedTimer = 0;

  /**
   * The number of words in the selected text (in the body, a text box, a note or a table cell), or
   * null with nothing selected, a figure picked, or text selected in a header or footer (whose words
   * the document's count leaves out). Counted as Review ▸ Word Count counts a selection. A long
   * selection is counted once the selecting stops, as the document's words are.
   */
  private pickedWords(f: DocFile): number | null {
    const wide = this.wideSelection(f);
    if (wide) {
      const w = this.wideCount;
      if (w?.of !== wide || w.t !== f.t || w.view !== f.review) this.wideCount = { of: wide, t: f.t, view: f.review, n: countText(this.wideText(f) ?? '').words };
      return this.wideCount!.n;
    }
    const ed = f.textEd;
    if (ed.collapsed || f.box?.hf) return null;
    const { start, end } = ed, t = ed.t, view = f.review;
    const p = this.pickedCount;
    if (p && p.t === t && p.start === start && p.end === end && p.view === view) return p.n;
    const work = (): number | null => {
      const text = rangeText({ runs: t.runs, objects: f.t.objects }, [start, end], view);
      // a figure picked (a selection of the figure alone) is not a selection of words
      const n = text.split(OBJECT_CHAR).join('') ? countText(text).words : null;
      // (kept when null too: a long selection of only figures or hidden text is not counted over and over)
      this.pickedCount = { t, start, end, view, n };
      return n;
    };
    clearTimeout(this.pickedTimer);
    if (end - start < 20000) return work();
    this.pickedTimer = window.setTimeout(() => {
      if (this.file !== f || typeof document === 'undefined') return;
      work();
      this.updateStatus();
    }, 150);
    // (meanwhile the last count, while a selection is being dragged longer or shorter)
    return p?.t === t ? p.n : null;
  }

  /** What is selected that no editor's selection holds: table cells dragged across, or text with similar formatting. */
  private wideSelection(f: DocFile): object | null {
    if (this.cellRange && this.rangeNow()) return this.cellRange;
    const s = this.similar;
    return s && !f.box && s.t === f.t && s.at[0] === f.ed.start && s.at[1] === f.ed.end ? s : null;
  }

  /** The text of wideSelection as Word Count counts it. */
  private wideText(f: DocFile): string | null {
    const of = this.wideSelection(f);
    if (!of) return null;
    if (of === this.similar) return rangesText(f.t, this.similar.ranges, f.review);
    const b = this.cellRange!, o = f.t.objects[b.id];
    return o?.kind === 'table' ? cellsText(o.table.rows, b, f.t.objects, f.review) : null;
  }

  private wideCount: { of: object; t: DocText; view: DocFile['review']; n: number } | null = null;

  /** The status bar: the page the caret is on, and the words. */
  private updateStatus(): void {
    const f = this.file;
    const status = document.querySelector<HTMLElement>('#doc-status');
    if (!f || !status) return;
    // the text as Review ▸ Word Count counts it: tables, text boxes and notes in; deleted text left
    // out in Simple Markup and No Markup
    const shown = (): string => documentText(f.t, true, f.review);
    const count = (t: string) => countText(t).words;
    const w = this.words;
    if (w?.f !== f) { const text = shown(); this.words = { f, t: f.t, view: f.review, text, n: count(text) }; }
    else if (w.t !== f.t || w.view !== f.review) {
      const text = shown();
      if (w.text === text) Object.assign(w, { t: f.t, view: f.review });
      else {
        clearTimeout(this.wordTimer);
        this.wordTimer = window.setTimeout(() => {
          // the page can be gone by now (a test's window closed before the count came due)
          if (this.file !== f || typeof document === 'undefined') return;
          const now = shown();
          this.words = { f, t: f.t, view: f.review, text: now, n: this.words?.text === now ? this.words.n : count(now) };
          this.updateStatus();
        }, 300);
      }
    }
    const lay = f.layout();
    const c = f.ed.caret();
    // (typing in a header or footer, a note, a text box or a table cell: the page it is on, not the body's caret's)
    const b = f.box;
    const boxPage = !b ? undefined : b.hf ? b.hf.page : b.cell ? lay.tables.get(b.id)?.rows[b.cell.r]?.page : lay.notes.get(b.id)?.page ?? lay.objects.find((o) => o.id === b.id)?.page;
    const page = boxPage ?? lay.pages.findIndex((p) => c.line >= p.first && c.line < p.end);
    const words = this.words!.n;
    // text selected (in the body, a text box, a note or a table cell): "12 of 340 words", as Word's status bar
    const picked = this.pickedWords(f);
    const wordCount = picked === null ? `${words.toLocaleString()} word${words === 1 ? '' : 's'}` : `${picked.toLocaleString()} of ${words.toLocaleString()} word${words === 1 ? '' : 's'}`;
    // the views without pages have no page numbers to show
    const where = lay.pages.some((p) => p.section > 0) ? `  ·  Section ${(lay.pages[page]?.section ?? 0) + 1}` : '';
    status.textContent = continuous(f.view.kind) ? `${VIEW_LABEL[f.view.kind]}  ·  ${wordCount}` : `Page ${page + 1} of ${lay.pages.length}${where}  ·  ${wordCount}`;
  }
}


/** The structures, equations and pictures in copied text (also in its tables' cells), which go to other programs and the other modes as nothing. */
export function leftOutOf(objects: Record<number, DocObject>, runs: TextRun[], /** What of a cell's text the markup view shows: a picture deleted in it wasn't in the copy. */ seen: (runs: TextRun[]) => TextRun[] = (x) => x): LeftOutCounts {
  const n: LeftOutCounts = { structure: 0, equation: 0, picture: 0 };
  const count = (ids: number[], deep: number) => {
    for (const id of ids) {
      const o = objects[id];
      if (o?.kind === 'drawing') n.structure++;
      else if (o?.kind === 'math') n.equation++;
      else if (o?.kind === 'picture') n.picture++;
      else if (o?.kind === 'table' && deep < 8) count(o.table.rows.flatMap((row) => row.flatMap((c) => objectsInText(seen(c.runs)))), deep + 1);
    }
  };
  count(objectsInText(runs), 0);
  return n;
}

/** The tables of pasted HTML (not those inside another table), each as HTML of its own. */
export function tablesIn(html: string): string[] {
  const body = pageOf(html).body;
  return [...body.querySelectorAll('table')].filter((t) => !t.parentElement?.closest('table')).map((t) => {
    // (in the styles of what it is in, the nearest ones, which its text has too)
    const styles: string[] = [];
    for (let e = t.parentElement, n = 0, room = 4000; e && e !== body && n < 30 && room > 0; e = e.parentElement, n++) { const s = e.getAttribute('style'); if (s && (room -= s.length) >= 0) styles.push(s); }
    return styles.reduce((h, s) => { const d = body.ownerDocument.createElement('div'); d.setAttribute('style', s); const shell = d.outerHTML; return shell.slice(0, -6) + h + '</div>'; }, t.outerHTML);
  });
}

/** Is this pasted HTML a table and nothing more (cells copied), rather than text with a table in it? */
export function onlyTable(html: string): boolean {
  if (!/<table[\s>]/i.test(html)) return false;
  const body = new DOMParser().parseFromString(html, 'text/html').body;
  if (!body.querySelector('table')) return false;
  for (const t of [...body.querySelectorAll('table')]) t.remove();
  return !(body.textContent ?? '').trim();
}

/** Tab-separated text with the same number of cells on every line (cells copied, with no HTML), as rows; else null. */
export function tsvTable(text: string): ReturnType<typeof pastedTable> {
  // (a molfile or CXSMILES with a tab in it is a structure's text, pasted as text, not cells)
  if (isStructureText(text)) return null;
  // (the end's line breaks taken off in one pass: an end-anchored pattern retries from each one of a long run)
  const lines = trimEndNewlines(text.replace(/\r\n?/g, '\n')).split('\n');
  const tabs = (l: string) => l.split('\t').length - 1;
  if (!tabs(lines[0]) || lines.some((l) => tabs(l) !== tabs(lines[0]))) return null;
  return pastedTable(null, text);
}

/**
 * Columns as wide as their widest cell (text unwrapped, structures at their own size), the
 * table no wider than the text: Word's AutoFit to Contents.
 */
export function fitDocColumns(t: TableData, f: DocFile, textW: number, room = textW): TableData {
  const cols = t.cols.map((_, c) => {
    let w = 18;
    t.rows.forEach((row, r) => {
      if (!row[c] || isCovered(t, r, c) || spanOf(t, r, c) > 1) return;
      w = Math.max(w, f.layouter.naturalCellWidth(f.t, t, r, c));
    });
    return Math.ceil(w);
  });
  // (a merged cell takes the room that is left on the page, and wraps in it, as the columns' own texts come first)
  const own = cols.reduce((a, b) => a + b, 0);
  widenForMerged(t, cols, (r, c) => f.layouter.naturalCellWidth(f.t, t, r, c), room - own);
  const total = cols.reduce((a, b) => a + b, 0);
  return { ...t, cols: total > textW ? cols.map((w) => (w * textW) / total) : cols };
}

/** Columns wider together than `room` made to fit it: the widest ones only, so that the narrow ones keep their text on one line. */
export function narrowedTo(cols: number[], room: number): number[] {
  let left = room, most = Infinity;
  [...cols].sort((a, b) => a - b).forEach((w, i) => {
    if (most !== Infinity) return;
    const even = left / (cols.length - i);
    if (w > even) most = even; else left -= w;
  });
  return cols.map((w) => Math.min(w, most));
}

const EDIT_STYLE_KEY = 'chem-illustrator.makeEditable.style';

/** The style Make Editable used last (Match Original Style the first time). */
function lastEditStyle(): StyleChoice {
  try { return localStorage.getItem(EDIT_STYLE_KEY) === 'default' ? 'default' : 'match'; } catch { return 'match'; }
}

function setLastEditStyle(c: StyleChoice): void {
  try { localStorage.setItem(EDIT_STYLE_KEY, c); } catch { /* not kept */ }
}

/** Review > Original Pictures, as last chosen (Show When Editing at first). */
const ORIGINAL_PICTURES_KEY = 'chem-illustrator.originalPictures';
function savedOriginalPictures(): 'all' | 'editing' | 'none' {
  try { const v = localStorage.getItem(ORIGINAL_PICTURES_KEY); return v === 'all' || v === 'none' ? v : 'editing'; } catch { return 'editing'; }
}
