// The SI Project tab: a Supporting Information kept as Chem SI Assistant keeps it (a folder of
// readable files, src/si/project.ts), worked on here. On the left, the project's sections with
// their compounds; in the middle, the selected page: a compound's data, a Data section's ID
// table and fields, or a section's text. Every change is saved to the folder as it is made, so
// there is nothing to Save, and the project opens in SI Assistant as it is.
//
// Structures are drawn with the drawing tools (Edit Structure); compounds go to and come from
// the Compound Library; references come from My Library.

import { commandRun } from '../last-commands';
import { savingField } from '../editor/field-keys';
import { pairInOrder } from '../si/outside-change';
import { twoD } from '../si/spectrum-2d';
import { textBlockName } from '../si/front-layout';
import { lastPageBeforeSpectra, pagesTo, siPageCount, withPageCount, writesPageCount, type Laid, type LaidDoc } from '../si/spectra-pages';
import { dropFailureReason, keyForWindowOver, markFilesTaken } from './window-drop';
import { chargeDigitEdits, chargeNote } from '../text/charge-digits';
import { fieldLabelNodes } from './field-label';
import { hasFormatting } from './si-paste-html';

/** Render a static rich field/part label containing `<i>`, `<sub>`, or `<sup>` tags as DOM nodes. */
export function richLabelNodes(html: string): Node[] {
  const out: Node[] = [];
  const re = /<(i|sub|sup)>([^<]*)<\/\1>/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m.index > at) out.push(document.createTextNode(html.slice(at, m.index)));
    const tag = document.createElement(m[1]);
    tag.textContent = m[2];
    out.push(tag);
    at = m.index + m[0].length;
  }
  if (at < html.length || !out.length) out.push(document.createTextNode(html.slice(at)));
  return out;
}
import { MentionTip, type MentionInfo } from './si-mention-tip';
import type { Tab } from '../workspace';
import type { Contents, Doc } from '../model';
import type { DocStyle } from '../style';
import { defaultStyles, defaultWatermark, WATERMARKS, type DocText, type Watermark } from '../document/document';
import { compileSi, compoundBookmark, siMark, labelKey, objectLabelSets, sectionLandscape, setNewPage, spectraPagesBefore, startsNewPage, type CompileHost, type SiPreviewTarget, type SiTableRef } from '../si/compile-doc';
import type { FlagChange, SiPreview } from './si-preview';
import { addFlagComments, fieldNameOn } from '../si/flag-comments';
import { mentionPicker, threadCard } from './comment-cards';
import { EDIT_KEY, NO_CROP, editRecord, isPlain, pictureEditOf, shownWidth, turned, type Crop, type PictureEdit, type Turn } from '../si/picture-edit';
import { askCrop, editableKind, printedSize, renderEdited, sourceSize } from './si-crop';
import { popupHost } from './popup-host';
import type { CommentThread } from '../document/comments';
import { freshBarrier, neighbourPage, pushBarrier, wheelPixels } from '../si/page-barrier';
import { pageOf, pageSettings, storeHyphenation, storeWatermark } from '../si/page-setup';
import { DocTablesUI, penControlsIn, showPen, wirePen, type PenControls } from './doc-tables-ui';
import { PT_PER_CM, moveColumnBorder, setColumnWidthCm, setColumnWidthsCm, textWidthOf } from '../si/table-format';
import { parseLength } from './doc-panel';
import { cmRead, cmShown, lengthUnit, onLengthUnit, showLengthUnits } from './length-unit';
import { siPreviewPrefs } from './mode-prefs';
import { importNotice } from './si-import-notice';
import { captionSrc, compoundSrc, gpSrc, parseSrc, sectionSrc, sourceAccess } from '../si/source-map';
import { CUSTOM_TEXT_FILE, customShown, customTextJson, readCustomText, readCustomTextToChange } from '../si/custom-text';
import { PREVIEW_FORMAT_FILE, paraLookOf, previewFormatsJson, readPreviewFormats, readPreviewFormatFileToChange, type FormatLook, type RunFormatLook } from '../si/preview-format';
import { BULLET_LIBRARY, LIST_SCHEMES, indentPatch, listPatch, numberedListRange, wholeItems } from '../text/paragraphs';
import type { ParaStyle } from '../model';
import type * as rt from '../richtext';
import { FontBox } from './font-box';
import { FloatBox } from './float-box';
import { Ruler } from './ruler';
import { PanelFields, buildParaRows } from './para-rows';
import { editTabStops } from './tabs-dialog';
import { wordPasteChoices } from './paste-options';
import { fillListPickers } from './list-pickers';
import { stepSize } from '../text/format';
import type { DocView } from './doc-view';
import { FIT_WIDTH_ICON, statusZoom, type StatusZoom } from './status-zoom';
import { scriptText, spectrumRuns } from '../si/format';
import { defaultsJson, captionText, headerParts, nucleiInFileName, nucleusSaid, otherMeasurement, reportItems, sectionDefaults, spectrumItems, type SpectrumLayout } from '../si/spectra';
import type { LibCompound, LibraryData, LibReference } from '../library/library';
import { ChangedOutsideError, isStructureFile, SiProject, SiProjectError, compoundName, compoundsOf, defaultFieldsOf, fieldKeys, fieldsOf, flagsOf, idOverride, idTableOf, isAnchored, offPage, pageFlagKeys, printedName, projectDefaultFieldsOf, removedFieldsOf, spareFieldsOf, valuesOf, MAX_SECTION_DEPTH, PRIVATE_DIR, TYPE_LABELS, type Json, type SiCompound, type SiScheme, type SiSection } from '../si/project';
import { displayId, cellKey, normalizeId, type IdReport } from '../si/compound-ids';
import { ALL_FIELDS, NUCLEI, SPECTRUM_TYPES, fieldDef, hrmsAdduct, learnedChoices, markAdductTyped, nucleusLabel, partText, percentText, reportNucleus, withUnit, CORE_FIELDS, LIBRARY_FIELDS, type FieldDef, type Part, type FieldEntry } from '../si/fields';
import { CITE, MENTION, parseMarkup, type Paragraph } from '../si/markup';
import { CAPTION_KEY, captionPlain, isCaptionTableId, liftCaptions, placeholderText, storedCaption } from '../si/object-captions';
import { newId } from '../si/ids';
import { LiveSiError, READ_ONLY_LIVE, changeLabel, pastedDrawingRefusal, pastedMolfileQueries, planChange, readSi, type Planned, type SiChange, type SiReadWhat } from '../si/live-si';
import { capitalizeName } from '../si/chem-names';
import { putHtml } from './si-insert';
import { lookAround } from './si-look';
import { KEEP_TAGS, SiRichBox, htmlFor, keysNow, selectIn, selectionHasTag, selectionIn, typeInto, type FigureCopy, type PastedFigures } from './si-rich';
import { TypedTexts, markField, refusalsOf, type GivenBack } from './si-typed';
import { SiTableEditor } from './si-table';
import { SiFigureEditor } from './si-figure';
import { asPrinted, pictureMime } from '../render/images';
import { SiPictures, PICTURE_MIME, toPng as pngOf } from './si-picture';
import { SiXrayPage } from './si-xray';
import { SiAttachmentPage } from './si-attachment';
import { SiManuscriptPage, newManuscriptState, type ManuscriptState } from './si-manuscript';
import { cachedResult, problemsOf, type Finding as MsFinding } from '../si/ms-check';
import { SiFrontPage } from './si-front';
import { SiSchemePage } from './si-scheme';
import { SiSpectraPage } from './si-spectra';
import { caretPast, changeSelected, nextMisspelled, recheckAll, setSiDictionary, setSiTypesOff, siSpellingProblem, spellerReady } from './si-spell';
import { addDictionaryWord, dictionaryWords } from '../si/dictionary';
import { typingPrefs } from '../text/typing';
import { editReference } from './references-dialog';
import { cloneJson } from '../si/pyjson';
import { authorShown, blankRef, cleanRef, fetchDoi, groupName, newRefId, parseReferenceText, splitDois, type Reference } from '../document/references';
import { newTable } from '../si/tables';
import { NO_TEXT_IN_DRAWING, nativeClipboard, nativeText, pastedElementLists, readClipboardText, type Pasted } from '../io/clipboard';
import { ask, askChoice } from './ask';
import { askStructureFromName, type ToStructure } from './structure-from-name';
import type { LinkPlace } from './links-ui';
import { allWarnings, typedAsCalculated, type TypedHrms, chargeCountHint, compoundHrms, hrmsCalc, hrmsSpecies, hrmsTolerance, isDismissed, monoisotopic, outOfTolerance, parseNumber, ppmText, ID_KEY, ION_LABEL_KEY, printedIonLabel, suggestedSaltAdduct, type SiWarning } from '../si/checks';
import { FOUND_FROM_KEY, HRMS_DIR, MAX_FILE_BYTES as MAX_REPORT_BYTES, PRINT_KEY, chooseMatch, formatMz, foundIsFromReport, foundIsPicked, keptCandidate, pickFound, reportRemoved, updateFound, withFilledFrom, vendorRawKind, type Candidate, type Match, type ReportData } from '../si/ms-reports';
import { readReportFile } from '../si/report-files';
import { adductDisplay, parseAdduct, sameFormula, speciesLabel, ChemError, unreadableFacts, type MolFacts, type Peak } from '../si/chem';
import { POLYMER_NAME } from '../chem/polymer';
import { ENGINE_SKIPPED } from '../chem/client';
import { chargeAtEnd, formulaCharacters } from '../chem/formula';
import { settleAdduct, withoutKnownFormula } from '../si/hrms-evidence';
import { isUndecided } from '../si/suggestions';
import { SuggestionsPage, suggestionChip, suggestionsOf, type Place, type SuggestionHost } from './si-suggestions';
import { addInfo, infoIcon } from './info-tip';
import { computeLabels, type SiLabels } from '../si/labels';
import { projectWarnings, type ProjectWarning } from '../si/project-warnings';
import { siShown, siTypesOff } from '../si/warning-types';
import { siIgnored, siWarnings, type AnyWarning, type WarningsApp } from './si-warnings';
import { hiddenText, offTypes, typeName, warningMenu, type WarningsHost } from './warnings-view';
import { warningType } from '../warnings/types';
import { openTrash } from './si-trash';
import { compoundsUnder } from '../si/trash';
import { saveSnapshot } from '../si/snapshot';
import { journalOf, type UndoStep } from '../si/journal';
import type { LiveProject, Screen } from '../si/share/live';
import type { Reviewed } from '../si/share/session';
import type { SiReview } from './si-review';
import { lookupName, PUBCHEM_PAGE, withoutRacemicCenters } from '../si/pubchem-name';
import { PASTE_TYPE_LABELS, guessPastedType, hasFluorine, keptLine, pastedStem } from '../si/spectrum-paste';
import { FIXED_COLUMNS, sectionPath, availableColumns, buildRows, chosenColumns, columnWidths, fieldLabel, filterOf, hiddenFixed, isCompact, isSplit, movedColumns, projectScope, sectionScope, setView, statusColors, storeStatusColors, summarize, summaryText, type DashboardFacts, type FixedColumn, type Row, type Scope } from '../si/dashboard';
import { dashboardGrid, pinDashHeads, projectSummaryCard, sectionDashboard, statusColorsBody, type GridOptions } from './si-dashboard';
import { askPatternIds, fieldsBody, idTableBody, type IdGroup } from './si-dash-dialogs';
import { MAX_COPIES, checkCopies, copyableFields, duplicateCompound, duplicateScheme, neverCopiedFields } from '../si/duplicate';
import { popupMenu } from './popup-menu';
import { showContextMenu, type MenuItem } from './context-menu';
import { buildSelectGalleries } from './select-gallery';
import { FIGURE_WRAPS, figureKey, POSITIONS, POSITION_NAMES, WRAPS, WRAP_NAMES, clearOwnPlacements, kindOfKey, ownPlacement, placementOf, projectPlacement, storeOwnPlacement, storeProjectPlacement, structureKey, type OwnPlacement, type SiWrap } from '../si/placement';
import { DIALOG_LAUNCHER_ICON, fontGroupHtml, siFontBoxes, SI_FONT_OFF, SI_FONT_REASON } from './font-group';
import { RIBBON_ICONS } from './ribbon-icons';
import { paintCanRun } from './can-run';
import { formulaStyleRange, italicAt, italicBy, raisedAt, raisedBy } from './si-formula';
import { allBoxes, renameScheme } from '../si/scheme-edit';
import { HIGHLIGHT_MS, scrollToItem } from './motion';
import { paneEdge } from './pane-edge';
import { trimEndWhere } from '../text/space-runs';

/** Said when a change was made on a page of before the project was read again (Undo, Reload): its objects are no longer the project's. */
const READ_AGAIN = 'The project was reloading when this change was made, so the change was not saved. Apply it again.';
const PASTE_AGAIN = 'The SI project changed or another one was opened while the spectrum was read. Nothing was pasted: paste it again.';

/** A save that failed for a reason that may be over when it is tried again (a full disk, a locked file, a drive that is away): `isKept` tells the Live Preview to keep what was typed. */
class NotSavedYet extends Error { readonly isKept = true; }
/** `e` as such an error, unless it says why the change can't be made at all (or is a fault here). */
const stillToSave = (e: unknown): unknown => (e instanceof SiProjectError || e instanceof NotSavedYet || e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError ? e : new NotSavedYet(e instanceof Error ? e.message : String(e)));
/** Said when pasting text after a drawing copied here could not be put on the clipboard. */

export interface SiModeHost {
  flash(msg: string, ms?: number, action?: { label: string; run: () => void }): void;
  /** The status bar's text. */
  hint(text: string): void;
  /** What the shared warnings do outside the project (Settings ▸ Warnings, Review Warnings), and that the project's warnings may have changed. */
  warnings?(): (WarningsApp & { changed(): void }) | undefined;
  /** The tab's name or marks changed. */
  changed(): void;
  /** A change to a project could not be written to its folder, and its tab was left: the project is unsaved until it is. */
  notAll?(p: SiProject): void;
  /** Something the person must read: it stays until it is closed. */
  tell?(message: string): void;
  /** A molfile as a drawing (null when it can't be read). */
  contentsOf(molfile: string): Contents | null;
  /** A drawing as one molfile, or why it can't be. */
  molfileOf(c: Contents): { molblock: string | null; problem?: string; notes?: string[] };
  /** A picture (SVG markup) of a molfile's structure, drawn in the house style. */
  pictureOf(molfile: string): string | null;
  /** Formula and masses, with a flag for isotope labels omitted from the formula. */
  /**
   * `wildcard`: the structure has a wildcard atom (*), so no formula or masses (empty and 0);
   * `note`: why there are none otherwise (a numbered repeat group too large to draw out), said in their place.
   */
  analyze(molfile: string): Promise<{ formula: string; mw: number; exact: number; labeled: boolean; wildcard?: boolean; note?: string } | null>;
  smiles(molfile: string): Promise<string | null>;
  /** A polymer's own SMILES and repeat unit, as the Compound Library keeps it; undefined for a structure that isn't one, null for one the engine couldn't write. */
  polymer?(molfile: string): Promise<{ smiles: string; unit: string; parts: string } | null | undefined>;
  /** Draw a structure with the drawing tools, in `style` (else the project's); `done` gets it (null: cancelled). */
  editStructure(contents: Contents | null, title: string, done: (c: Contents | null) => void, style?: DocStyle, place?: string): void;
  /** A drawing as an SVG picture and as CDXML (to draw it again), in `style` (else the project's); null when empty. */
  drawingFiles(d: Contents | Doc, style?: DocStyle): { svg: string; cdxml: string } | null | Promise<{ svg: string; cdxml: string } | null>;
  /** A drawing as an SVG right away, for showing on screen only (never a file: a cropped picture is whole in it). */
  drawingSvgNow?(d: Contents | Doc, style?: DocStyle): string | null;
  /** A CDXML drawing as a drawing, with the file's own style (null when it can't be read). */
  contentsOfCdxml(text: string): { contents: Contents; style: DocStyle } | null;
  /** What is on the clipboard: from a paste event, or read (a Paste button). */
  readClipboard(e?: ClipboardEvent): Promise<Pasted>;
  /** Whether a paste event's text is only the SMILES of a drawing on the clipboard (a copy from here or ChemDraw). */
  pasteHoldsDrawing?(e: ClipboardEvent): boolean;
  /** Whether Paste gives a drawing copied here that the browser would not put on the clipboard (copyWasRefused). */
  copyRefused?(): boolean;
  /** The library (loaded): what it holds now, and a change to it. */
  library(): Promise<{ now: LibraryData; change(f: (lib: LibraryData) => LibraryData): void; /** Why it couldn't be read or saved, or ''. */ problem?: string; /** Why changes to it aren't saved now, or ''. */ unsavedWhy?(): string; /** Say it when the save of what was just added fails. */ sayIfNotSaved?(): void }>;
  /** Files chosen to add (spectra, other files). */
  pickFiles(label: string, exts: string[]): Promise<{ name: string; bytes: Uint8Array }[]>;
  /** File ▸ New ▸ SI Project: a new project, opened in its tab (null: none made; absent: can't be made here). */
  newSiProject?: (() => Promise<SiProject | null>) | null;
  /** Project ▸ Reload Project for a project file: open it again from the file. */
  reloadFile?: ((p: SiProject) => Promise<void>) | null;
  /** Project ▸ Save a Copy Without History… for a project that is shared: what was changed, replaced or deleted before is not in the copy. */
  saveWithoutHistory?: ((p: SiProject) => Promise<void>) | null;
  /** Why snapshots can't be saved for this project (the web version: they go beside the file), or null. */
  noSnapshotWhy?: ((p: SiProject) => string | null) | null;
  /** What the checks need from structures (molfiles): formula, pieces, distinct carbons, H counts. */
  siFacts(mols: string[]): Promise<(MolFacts | null)[]>;
  /** The facts of the structure a systematic name says, read without the internet; null when it can't be read. */
  nameFacts?(name: string): Promise<MolFacts | null>;
  /** A drawing's own size in points, in the SI drawing style. */
  sizeOf(c: Contents): { w: number; h: number } | null;
  /** The compiled SI, opened as a document named `name` (and, with `pdf`, saved as a PDF too). */
  openCompiled(doc: DocText, name: string, pdf: boolean, watch?: { hide(): void; show(): void; progress(done: number, total: number): Promise<void>; readonly cancelled: boolean }): Promise<void>;
  /** The SI project's drawing style now (its structures in the live preview). */
  siStyle(): DocStyle;
  /** Insert ▸ Symbol's window (it types into the SI text box last typed in). */
  openSymbols(): void;
  /** Put text on the clipboard as plain text and HTML; false when the clipboard couldn't be used (the app has said so). */
  copyRich(text: string, html: string): Promise<boolean | void>;
  /** The app's name reader (Structure from Name or SMILES): a structure for a name, SMILES or CAS RN. */
  toStructure?: ToStructure;
  /** A structure's systematic name, given only when the name reads back as the same structure. */
  nameStructure(molfile: string): Promise<{ ok: true; name: string } | { ok: false; message: string }>;
  /** The Drawing Style window, for an SI project's style (Project Settings ▸ Structures); null when cancelled. */
  chooseDrawingStyle(current: DocStyle, note: string): Promise<DocStyle | null>;
  /** The documents open in Chemweave (for the manuscript check), each saved as .docx when asked. */
  openDocuments(): { name: string; bytes(): Promise<Uint8Array> }[];
  /** Compile ▸ Save Word Snapshot: the project's Word snapshot saved now (si/snapshot-docx.ts). */
  saveSnapshotDocx?(p: SiProject): Promise<void>;
}

/** An SI compound as the Canvas shows it (its card in the Analysis panel). */
export interface SiCard {
  tab: Tab;
  compoundId: string;
  project: string;
  section: string;
  id: string;
  name: string;
  filled: number;
  total: number;
  missing: string[];
  warnings: string[];
  yieldText: string;
  hrms: string;
}

/** The most of a text shown in a message. */
const LONG_TEXT = 2000;
const heldText = (h: Held): string => (h.typed ? h.typed().shown().plain : h.from?.value ?? '');

/** What is kept for one open project: its structures as read, its warnings, its report files as read, its thumbnails, and its saves in order. */
interface Kept {
  mols: Map<string, string>;
  warnings: Map<string, SiWarning[]>;
  reportData: Map<string, Promise<ReportData>>;
  reportMatches: Map<string, Match | null>;
  /** Its structures are being read. */
  loading: boolean;
  /** Small pictures of attached files by path, and the object URLs made for them. */
  thumbs: Map<string, Promise<string | null>>;
  urls: string[];
  /** Pictures of the original lines of an import's suggestions, by where they are: shown until the project is closed, never saved. */
  lines: Map<string, string>;
  /** Its changes, one after another (never rejected). */
  queue: Promise<void>;
  /** How many changes could not be written to its folder (each said as it failed). */
  failed: number;
  /**
   * Changes that could not be written, typed in a box that is gone since (another tab, another page). They go before every later change: tried
   * again before each of those, before each save and as the tab shows. One still refused when a later change is written is given back to
   * the person instead (it could put older text over newer).
   */
  held: Held[];
  /** How many of the failures counted (`failed`, the project's `refusals`) are of changes kept to be written later. */
  heldCount: number;
  /** A change made on a page with saves of its own could not be written as its tab was left, and is on no page now: said once its tab shows. */
  isLacking: boolean;
  /** What is typed on its pages with saves of their own and not saved yet. */
  typed: TypedTexts;
  /** Its tab is being closed with Don't Save: nothing of it is given back. */
  isDropped: boolean;
  /** Its figure, table and scheme labels as last worked out (null: not yet), for mentions of ones that are gone. */
  labels: SiLabels | null;
  /** The typed found m/z values that are the calculated ones, when they are too many for chance (null: not). */
  typedHrms: TypedHrms | null;
  /** The warnings about the project as a whole (duplicate labels, broken mentions in section texts…), as last worked out. */
  projectWarnings: ProjectWarning[];
  /** Something other than one compound's values changed since they were worked out; they are being worked out; asked for again meanwhile. */
  stale: boolean;
  busy: boolean;
  timer: number;
  /**
   * Compounds whose HRMS values an Undo or Redo changed, with its journal's count of changed files
   * just after it: their found m/z isn't filled again from the reports until something more changes.
   */
  undone: Map<string, number>;
}

/** A change that could not be written, as `act` was given it. */
interface Held { f: () => Promise<unknown>; rev: number; redraw: boolean; only?: SiCompound; typed?: () => SiRichBox; label: string; foldOnto?: string; from: { input: HTMLInputElement; value: string } | null }

/** How long after the last key others' changes to a shared project still wait. */
const TYPING_REST_MS = 1500;
/** How long a value that could not be saved by itself (Found m/z, from the reports) waits before it is tried again, in ms. */
const FILL_AGAIN = 3000;

/** How wide the panes have between them: the pane itself, less the Reviewing Pane standing beside it (0 where nothing is laid out yet). */
function paneRoomOf(pane: HTMLElement): number {
  const w = pane.clientWidth;
  if (!w) return 0;
  const pad = typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(pane).paddingRight) : 0;
  return Math.max(0, w - (Number.isFinite(pad) ? pad : 0));
}

/** The most pages of one spectrum file the live preview draws. */
const SPECTRA_PREVIEW_PAGES = 20;
const CHEVRON_OPEN = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHEVRON_SHUT = '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

type Pick = { kind: 'project' } | { kind: 'section'; id: string } | { kind: 'compound'; id: string } | { kind: 'scheme'; id: string } | { kind: 'spectra'; id: string; section: string } | { kind: 'references' } | { kind: 'manuscript' } | { kind: 'warnings' } | { kind: 'suggestions' } | { kind: 'dashboard' };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** A small icon (the same line drawings as the mockups). */
const ICON: Record<string, string> = {
  section: '<path d="M3 6.5h7l2 2h9v11H3z"/>',
  flask: '<path d="M9 2.5h6M10 2.5v6l-5.5 10a1.5 1.5 0 0 0 1.3 2.2h12.4a1.5 1.5 0 0 0 1.3-2.2L14 8.5v-6"/><path d="M7 15h10"/>',
  page: '<path d="M6 2.5h8l4 4v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1z"/><path d="M14 2.5v4h4"/>',
  scheme: '<polygon points="5,8 8,9.7 8,13.3 5,15 2,13.3 2,9.7"/><path d="M10 11.5h5M13.5 10l1.5 1.5-1.5 1.5"/><polygon points="19,8 22,9.7 22,13.3 19,15 16,13.3 16,9.7"/>',
  spectrum: '<path d="M2.5 20.5h19"/><path d="M4 20V18M7 20v-9M8.5 20v-6M12 20v-14M13.5 20v-4M17 20v-8M19 20v-3"/>',
  xray: '<ellipse cx="7" cy="8" rx="3" ry="2"/><ellipse cx="17" cy="9" rx="2.6" ry="3.2"/><ellipse cx="11" cy="17" rx="3.2" ry="2.2"/><path d="M9.6 9.2 10.6 14.8M14.5 9.2 7.8 7.8M15.6 11.6 13.2 15.6"/>',
  grid: '<rect x="3.5" y="4" width="17" height="16" rx="1.5"/><path d="M3.5 9h17M3.5 14.5h17M9.5 4v16"/>',
  refs: '<path d="M5 4h11a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h11"/>',
  check: '<path d="M4 12.5l5 5 11-11"/>',
  ask: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9.5a2.8 2.8 0 1 1 4 2.5c-.9.5-1.3 1-1.3 2M12 16.8v.2"/>',
  warn: '<path d="M12 3 22 20H2z"/><path d="M12 9.5v5M12 17.2v.3"/>',
  flag: '<path d="M5 21V3.5M5 4h11l-2 4 2 4H5"/>',
  remove: '<circle cx="12" cy="12" r="8"/><path d="M8.5 12h7"/>',
  add: '<path d="M12 6v12M6 12h12"/>',
  open: '<circle cx="12" cy="12" r="5"/>',
  chev: '<path d="M8 10l4 4 4-4"/>',
  si: '<path d="M6.5 2.75h8l4.5 4.5v12.5a1.5 1.5 0 0 1-1.5 1.5h-11a1.5 1.5 0 0 1-1.5-1.5v-15.5a1.5 1.5 0 0 1 1.5-1.5z"/><text x="12" y="17.2" font-size="7.2" font-weight="700" text-anchor="middle" stroke="none" fill="currentColor">SI</text>',
};
const svg = (k: string, s = 14): string => `<svg class="si-ic" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

/** Synchronous Scrolling's button in the Live Preview's header: two pages, an arrow up and down between them. */
const SYNC_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="2" width="4.5" height="12" rx="0.6"/><rect x="10" y="2" width="4.5" height="12" rx="0.6"/><path d="M8 4.2v7.6M6.6 5.6L8 4.2l1.4 1.4M6.6 10.4L8 11.8l1.4-1.4"/></svg>';
const SYNC_TIP = 'Synchronous Scrolling: scrolling the Live Preview to another compound or section opens its page here, a moment after you stop. It never changes page while a field of the page is selected or being typed in.';

/** The ribbon: what each button does is its data-si command. */
/** Why Home ▸ Paragraph is greyed while typing on the SI page. */
/** What Undo calls the alignment buttons. */
const ALIGN_NAMES: Record<string, string> = { left: 'Align Left', center: 'Center', right: 'Align Right', justify: 'Justify' };
const SI_PARA_REASON = 'The SI page’s paragraphs take their alignment, indents and spacing from the journal style (Project Settings ▸ Styles). To change some paragraphs, click in them in the Live Preview.';
/** Why Insert ▸ Link and Equation are greyed: they work in the Live Preview's text. */
const SI_PV_REASON = 'Links and equations go in the Live Preview’s text: click where they go there first (the SI page’s fields hold neither).';

const RIBBON = `
  <div class="rb-tabs">
    <div class="rb-tablist" role="tablist" aria-label="Ribbon tabs">
      <button role="tab" data-si-tab="home" aria-selected="true">Home</button>
      <button role="tab" data-si-tab="project" aria-selected="false">Project</button>
      <button role="tab" data-si-tab="insert" aria-selected="false">Insert</button>
      <button role="tab" data-si-tab="layout" aria-selected="false">Layout</button>
      <button role="tab" data-si-tab="references" aria-selected="false">References</button>
      <button role="tab" data-si-tab="review" aria-selected="false">Review</button>
      <button role="tab" data-si-tab="view" aria-selected="false">View</button>
      <button role="tab" data-si-tab="tabledesign" aria-selected="false" class="rb-context" hidden title="Shown while you are in a table">Table Design</button>
      <button role="tab" data-si-tab="table" aria-selected="false" class="rb-context" hidden title="Shown while you are in a table">Table Layout</button>
      <button role="tab" data-si-tab="figure" aria-selected="false" class="rb-context" hidden title="Shown while a figure is selected">Picture Format</button>
      <button role="tab" data-si-tab="place" aria-selected="false" class="rb-context" hidden title="Shown while a compound's structure or a figure is selected in the Live Preview">Picture Format</button>
      <button role="tab" data-si-tab="xray" aria-selected="false" class="rb-context" hidden title="Shown on an X-ray structure's page">Crystal Structure</button>
      <button role="tab" data-si-tab="attach" aria-selected="false" class="rb-context" hidden title="Shown on an Attachment section's page">Attachment</button>
      <button role="tab" data-si-tab="ms" aria-selected="false" class="rb-context" hidden title="Shown on the Manuscript Check page">Manuscript Check</button>
      <button role="tab" data-si-tab="dash" aria-selected="false" class="rb-context" hidden title="Shown on the Dashboard and on a Data section's page">Dashboard</button>
      <button role="tab" data-si-tab="scheme" aria-selected="false" class="rb-context" hidden title="Shown on a scheme page">Scheme</button>
      <button role="tab" data-si-tab="spectrum" aria-selected="false" class="rb-context" hidden title="Shown on a compound's spectra page">Spectrum</button>
      <button role="tab" data-si-tab="cover" aria-selected="false" class="rb-context" hidden title="Shown while you are editing the cover page">Cover Page</button>
    </div>
  </div>
  <div class="rb-panel" data-si-panel="insert" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="cover-page" data-ic="cover-page" title="Cover Page: the SI's title, authors, author notes and date, on the project's page"><span class="rb-icon">▤</span>Cover Page</button>
      <button class="rb-big" data-si-para="page-break" data-ic="page-break" title="Page Break: the paragraph the cursor is in, in the Live Preview, starts a new page (choose it again to take it off); kept every time the SI is compiled"><span class="rb-icon">⤓</span>Page Break</button>
    </div><div class="rb-label">Pages</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="import-si" data-ic="get-data" title="Import SI: read a Supporting Information (Word or PDF) and import its general procedures, compounds, sections, figures, tables and references, after checking them in a review window. One step of Undo"><span class="rb-icon">⇩</span>Import SI…</button>
      <button class="rb-big" data-si="ai-import" title="Import with AI: copy the guide for AI assistants, with a starting message, to paste into your AI's chat, and add a note for AI assistants (AGENTS.md) to this project. Close the project before your AI works on it"><span class="rb-icon">✦</span>Import with AI</button>
    </div><div class="rb-label">Import</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="new-table" data-ic="table" title="Add a table at the end of the Custom section's text (3 × 3, the first row its header); type its caption in its Caption box"><span class="rb-icon">▦</span>Table</button>
    </div><div class="rb-label">Tables</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="new-figure" data-ic="picture" title="A figure from a picture file (PNG, JPG, SVG or PDF), at the end of the Custom section's text; type its caption in its Caption box"><span class="rb-icon">▣</span>Picture</button>
      <button class="rb-big" data-si="new-figure-draw" data-ic="structure" title="A figure drawn with the drawing tools (a structure or scheme you can draw again), at the end of the Custom section's text"><span class="rb-icon">⌬</span>Draw Structure</button>
      <div class="rb-col">
        <button data-si="new-figure-paste" title="A figure from the copied picture or drawing (ChemDraw or Chemweave drawings stay vector pictures you can draw again)">Paste Picture</button>
        <button data-si="new-figure-compound" title="A figure of a compound's structure, its caption mentioning the compound">Compound…</button>
        <button data-si="new-figure-name" title="Structure from Name: a figure of the structure for a name, SMILES or CAS RN (a drawing you can draw again), at the end of the Custom section's text">Structure from Name</button>
      </div>
    </div><div class="rb-label">Figures</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="new-scheme" data-ic="smart-scheme" title="A new scheme page in the selected Data section (after the selected compound): starting materials, steps with their conditions, and products that can be compounds with IDs and data pages"><span class="rb-icon">⇶</span>Scheme Page</button>
      <div class="rb-col">
        <button data-si="to-scheme" title="Change the selected compound to a reaction scheme: a scheme page takes its place, with the compound (its data and ID kept) as the product of its first step">Change to Reaction Scheme…</button>
        <button data-si="out-of-scheme" title="Move the selected compound off its scheme page, to right after the scheme page; the box that showed it keeps a copy of its structure">Move Out of Scheme</button>
        <button data-si="into-scheme" title="Move the selected compound into a scheme page (listed after the compounds its boxes show; mark a box as it in the scheme to show it there)">Move Into Scheme…</button>
      </div>
    </div><div class="rb-label">Schemes</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="add-spectra" data-ic="chart-line" title="Add spectra (PDFs or pictures) to the selected compound"><span class="rb-icon">⩘</span>Spectra</button>
      <div class="rb-col">
        <button data-si="paste-spectrum" data-ic="paste" title="Paste a spectrum copied in Mnova (or a copied picture or PDF) onto the selected compound; one click chooses its type. Ctrl+V on the compound's Spectra field does the same">Paste Spectrum</button>
        <button data-si="add-nmr-report" title="Another NMR peak report on the selected compound (another nucleus, or another solvent)">NMR Report</button>
        <button data-si="add-hrms-report" title="Add the mass spectrometer's report files (PDF, CSV/TXT or Excel peak list, mzML, mzXML, MGF, JCAMP-DX, netCDF, a picture) to the selected compound: the found m/z is read from them">HRMS Report…</button>
      </div>
      <div class="rb-col">
        <button data-si="add-files" data-ic="insert-object" title="Add other files (PDFs or pictures) to the selected compound">Files…</button>
        <button data-si="add-stored" title="Store files with the selected compound (raw NMR data, .mnova files, HRMS spectra, photos…), kept in its private folder and never printed">Stored Files…</button>
      </div>
      <div class="rb-col">
        <button data-si="add-field" title="Add a field (melting point, Rf, IR, optical rotation…, or a custom one) to the selected compound, or to the selected section's list of fields">Field…</button>
        <button data-si="remove-field" title="Remove a field from the selected compound only (for example, HRMS for a known compound): it is not printed, counted, or checked, and its contents are preserved if you add it back">Remove Field…</button>
        <button data-si="new-gp" title="A new general procedure in the selected Data section (or the selected compound's): its text prints once at the start of the section, and its compounds get its sentence">General Procedure</button>
      </div>
    </div><div class="rb-label">Compound Data</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="add-author" title="Add an author to the cover page (on the project's page)">Author</button>
        <button data-si="add-affiliation" title="Add an author note to the cover page (an affiliation, or a note such as &quot;These authors contributed equally&quot;), with the next free letter">Author Note</button>
      </div>
    </div><div class="rb-label">Cover Page</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-pv="link" data-ic="link" title="Link (Ctrl+K): link the selected text in the Live Preview to a web page, DOI, email address, or a compound, figure, table, or scheme in the SI (exported as a live link in Word). Ctrl+click to follow; right-click to edit or remove"><span class="rb-icon">🔗</span>Link</button>
    </div><div class="rb-label">Links</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-pv="equation" data-ic="equation" title="Equation: an equation typed in LaTeX (x^2, \\frac{a}{b}, \\alpha) at the cursor in the Live Preview, in text of the SI's own; a Word equation in the Word file. Double-click it to change it"><span class="rb-icon">π</span>Equation</button>
      <button class="rb-big" data-si="symbol" data-ic="symbol" title="Type a symbol (°, Å, ±, Greek letters, arrows…) where you are typing"><span class="rb-icon">Ω</span>Symbol</button>
    </div><div class="rb-label">Symbols</div></div>
  </div>
  <div class="rb-panel" data-si-panel="tabledesign" hidden>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <label class="rb-field" title="Shading: the selected cells' background color (Select Table first for every cell)">Shading <input type="color" data-si-field="shade" value="#ffffff" /></label>
        <button data-si-tbl="shade-none" title="Remove shading from the selected cells">No Shading</button>
      </div>
    </div><div class="rb-label">Shading</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <label class="rb-field" title="The line style the Borders menu and the Border Painter draw">Line <select data-si-pen="style"></select></label>
        <label class="rb-field" title="How thick the line is, in points">Weight <select data-si-pen="width"></select></label>
        <label class="rb-field" title="The line's color">Pen <input data-si-pen="color" type="color" value="#000000" /><span data-si-pen="swatch" class="pen-swatch"></span></label>
      </div>
      <div class="rb-col">
        <button data-si-tbl="borders" aria-haspopup="true" title="Borders: give the selected cells' edges the line chosen (all, outside, inside, one side, or none); the ACS rules stay where no border is set">Borders ▾</button>
        <button data-si-tbl="painter" aria-pressed="false" title="Border Painter: click the edges of cells to give them the line chosen; drag along several. Esc stops">Border Painter</button>
      </div>
    </div><div class="rb-label">Borders</div></div>
  </div>
  <div class="rb-panel" data-si-panel="table" hidden>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-tbl="select-table" title="Select Table: select every cell, so the commands change the whole table">Select Table</button>
        <button data-si-tbl="gridlines" aria-pressed="false" title="View Gridlines: faint dotted lines in the Live Preview on table edges with no border, to see the cells (they don't print; the SI page always shows its cells)">View Gridlines</button>
      </div>
    </div><div class="rb-label">Table</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-tbl="row-above" title="A new row above the selected cells">Insert Above</button>
        <button data-si-tbl="row-below" title="A new row below the selected cells">Insert Below</button>
      </div>
      <div class="rb-col">
        <button data-si-tbl="col-left" title="A new column to the left of the selected cells">Insert Left</button>
        <button data-si-tbl="col-right" title="A new column to the right of the selected cells">Insert Right</button>
      </div>
      <div class="rb-col">
        <button data-si-tbl="del-rows" data-ic="delete" title="Delete the selected rows">Delete Rows</button>
        <button data-si-tbl="del-cols" title="Delete the selected columns">Delete Columns</button>
      </div>
      <div class="rb-col">
        <button data-si-tbl="del-table" title="Delete the table and its caption (it goes to the project's Trash)">Delete Table</button>
      </div>
    </div><div class="rb-label">Rows and Columns</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-tbl="merge" title="Merge Cells: join the selected cells (Shift+click selects a block) into one; their texts are joined and the first picture kept">Merge Cells</button>
        <button data-si-tbl="split" title="Split a merged cell back into single cells">Split Cells</button>
      </div>
      <div class="rb-col">
        <label class="rb-field" title="How many rows at the top are the header (a rule under them; repeated on a new page)">Header Rows <input type="number" class="rb-num" data-si-field="head" min="0" max="9" /></label>
      </div>
    </div><div class="rb-label">Merge</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-tbl="align-left" data-ic="align-left" title="Align the selected cells' text left (a whole column: the column)">Left</button>
        <button data-si-tbl="align-center" data-ic="align-hcenter" title="Center the selected cells' text (a whole column: the column)">Center</button>
        <button data-si-tbl="align-right" data-ic="align-right" title="Align the selected cells' text right (a whole column: the column)">Right</button>
      </div>
      <div class="rb-col">
        <button data-si-tbl="valign-top" aria-pressed="false" title="The selected cells' text at the top">Top</button>
        <button data-si-tbl="valign-center" aria-pressed="false" title="Center the selected cells' text vertically in the row (beside a tall structure)">Middle</button>
        <button data-si-tbl="valign-bottom" aria-pressed="false" title="The selected cells' text at the bottom">Bottom</button>
      </div>
      <div class="rb-col">
        <button data-si-tbl="cell-margins" title="Cell Margins: room between each cell's edge and its text, for the whole table or the selected cell">Cell Margins…</button>
      </div>
    </div><div class="rb-label">Alignment</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <label class="rb-field" data-length-unit="tip" title="Width of the selected cells' columns, in inches (or type cm, mm or pt); empty: the column fits its text">Width <input class="rb-text rb-num" data-si-field="col-width" spellcheck="false" /></label>
        <button data-si-tbl="distribute" title="Distribute Columns: every column the same width">Distribute Columns</button>
      </div>
      <div class="rb-col">
        <button data-si-tbl="fit-contents" title="AutoFit Contents: each column as wide as its text needs (no typed widths)">AutoFit Contents</button>
        <button data-si-tbl="fit-window" title="AutoFit Window: the table as wide as the text; with no widths typed, the columns share it by how much text each holds">AutoFit Window</button>
      </div>
    </div><div class="rb-label">Cell Size</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-tbl="picture" data-ic="picture" title="Put a picture file (PNG, JPG, SVG or PDF) in the selected cell, above its text"><span class="rb-icon">▣</span>Picture</button>
      <button class="rb-big" data-si-tbl="draw-structure" data-ic="structure" title="Draw a structure or scheme for the selected cell with the drawing tools (can be re-edited later)"><span class="rb-icon">⌬</span>Draw Structure</button>
      <div class="rb-col">
        <button data-si-tbl="paste-picture" title="Paste the copied picture or drawing (ChemDraw or Chemweave, kept as an editable vector graphic) into the selected cell">Paste Picture</button>
        <button data-si-tbl="compound" title="Put a compound's structure in the selected cell, with its ID under it">Compound…</button>
        <button data-si-tbl="remove-picture" title="Remove the picture from the selected cell (the file remains in images/)">Remove Picture</button>
      </div>
      <div class="rb-col">
        <label class="rb-field" title="The picture's printed width (empty: its own size, never wider than the text)">Custom width <input type="number" class="rb-num" data-si-field="width" min="0" step="0.05" /> <span data-length-unit></span></label>
      </div>
    </div><div class="rb-label">Cell Picture</div></div>
  </div>
  <div class="rb-panel" data-si-panel="place" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-place="position" data-ic="position" aria-haspopup="true" title="Position: in the line, or at the left, center or right with the text wrapping around it"><span class="rb-icon"></span>Position ▾</button>
      <div class="rb-fly rb-selgal" data-name="Wrap Text" data-ic="wrap-text" data-pic="wrap" title="How the text wraps around it"><select data-si-place-wrap>
          <option value="inline">In Line with Text</option>
          <option value="square">Square</option>
          <option value="topBottom">Top and Bottom</option>
          <option value="behind">Behind Text</option>
          <option value="front">In Front of Text</option>
        </select></div>
      <div class="rb-col">
        <button class="rb-labelled" data-si-place="reset" data-ic="picture-reset" title="Back to the Position and Wrap Text of Project Settings ▸ Layout"><span class="rb-lead"></span>Reset to Project Default</button>
        <button class="rb-labelled" data-si-place="apply-all" data-ic="format-painter" title="Apply these Position and Wrap Text settings to every item of this type (Project Settings ▸ Layout), resetting individual overrides"><span class="rb-lead"></span><span data-si-place-all>Apply to All Structures</span></button>
      </div>
      <button class="rb-big" data-si-place="rotate" data-si-place-for="figures" data-ic="rotate-cw" aria-haspopup="true" title="Rotate: rotate the picture 90° right or left, or flip it (its file is not changed)"><span class="rb-icon"></span>Rotate ▾</button>
    </div><div class="rb-label">Arrange</div></div>
    <div class="rb-group" data-si-place-for="figures"><div class="rb-row">
      <button class="rb-big" data-si-place="crop" data-ic="crop" title="Crop: cut the picture's sides (its file is not changed)"><span class="rb-icon"></span>Crop</button>
      <button class="rb-big" data-si-place="reset-picture" data-ic="picture-reset" title="Reset Picture: the original picture again, without its crop or rotation"><span class="rb-icon"></span>Reset Picture</button>
    </div><div class="rb-label">Picture</div></div>
  </div>
  <div class="rb-panel" data-si-panel="figure" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-fig="picture" data-ic="picture" title="Change Picture: a picture file (PNG, JPG, SVG or PDF) in place of the figure's"><span class="rb-icon">▣</span>Change Picture</button>
      <div class="rb-col">
        <button data-si-fig="paste-picture" title="The copied picture or drawing in place of the figure's">Paste Picture</button>
        <button data-si-fig="compound" title="A compound's structure in place of the figure's">Compound…</button>
        <button class="rb-labelled" data-si-fig="reset-picture" data-ic="picture-reset" title="Reset Picture: the original picture again, without its crop or rotation"><span class="rb-lead"></span>Reset Picture</button>
      </div>
    </div><div class="rb-label">Picture</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-fig="crop" data-ic="crop" title="Crop: cut the picture's sides (its file is not changed)"><span class="rb-icon"></span>Crop</button>
      <div class="rb-col">
        <label class="rb-field" title="The figure's printed width (empty: its own size, never wider than the text)">Custom width <input type="number" class="rb-num" data-si-field="fig-width" min="0" step="0.05" /> <span data-length-unit></span></label>
      </div>
    </div><div class="rb-label">Size</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-figplace="position" data-ic="position" aria-haspopup="true" title="Position: in the line, or at the left, center or right with its caption, the text wrapping around them"><span class="rb-icon"></span>Position ▾</button>
      <div class="rb-fly rb-selgal" data-name="Wrap Text" data-ic="wrap-text" data-pic="wrap" title="How the text wraps around the figure and its caption"><select data-si-figplace-wrap>
          <option value="inline">In Line with Text</option>
          <option value="square">Square</option>
          <option value="topBottom">Top and Bottom</option>
        </select></div>
      <button class="rb-big" data-si-fig="rotate" data-ic="rotate-cw" aria-haspopup="true" title="Rotate: rotate the picture 90° right or left, or flip it (its file is not changed)"><span class="rb-icon"></span>Rotate ▾</button>
    </div><div class="rb-label">Arrange</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-fig="remove-figure" data-ic="delete" title="Remove the figure and its caption from the text (the image file remains in images/)"><span class="rb-icon">✕</span>Delete Figure</button>
    </div><div class="rb-label">Figure</div></div>
  </div>
  <div class="rb-panel" data-si-panel="cover" hidden>
    <div class="rb-group"><div class="rb-row" data-si-cover-spacing></div><div class="rb-label">Spacing</div></div>
  </div>
  <div class="rb-panel" data-si-panel="attach" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-attach="choose" data-ic="insert-object" title="Choose File: the PDF or picture printed as this section (a copy is kept in the project; the one it replaces goes to the Trash). A file can also be dropped on the preview"><span class="rb-icon">▤</span>Choose File</button>
      <button class="rb-big" data-si-attach="remove" data-ic="delete" title="Remove File: moves the file to the project Trash (restore from Project ▸ Trash)"><span class="rb-icon">✕</span>Remove File</button>
    </div><div class="rb-label">File</div></div>
  </div>
  <div class="rb-panel" data-si-panel="xray" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-xray="choose-cif" data-ic="insert-object" title="Choose CIF: the structure's CIF file (a copy is kept in the project; the one it replaces goes to the Trash)"><span class="rb-icon">▤</span>Choose CIF</button>
      <button class="rb-big" data-si-xray="under-compound" aria-pressed="false" title="Under the Compound: print the structure with the compound it shows, after the compound's data, instead of as a section of its own. With several under one compound, Move Up and Move Down set their order"><span class="rb-icon">▤</span>Under the Compound</button>
    </div><div class="rb-label">Structure</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-xray="copy-svg" title="Copy As SVG: the structure as a vector picture, to paste into another program">Copy As SVG</button>
        <button data-si-xray="copy-picture" title="Copy As Picture: a metafile and bitmap on Windows (Word and PowerPoint keep it sharp), a PNG elsewhere">Copy As Picture</button>
        <button data-si-xray="save-picture" title="Save the structure as an SVG or PNG picture">Save as Picture…</button>
      </div>
      <div class="rb-col">
        <button data-si-xray="copy-table" title="Copy the crystal data table as it prints, to paste into Word, Excel or a document">Copy Table</button>
      </div>
    </div><div class="rb-label">Copy and Save</div></div>
  </div>
  <div class="rb-panel" data-si-panel="references" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="toc" data-ic="insert-toc" title="Table of Contents: its title, the headings it lists and whether its lines link to them, on the project's page (the compiled SI makes it)"><span class="rb-icon">☰</span>Table of Contents</button>
    </div><div class="rb-label">Table of Contents</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="insert-citation" data-ic="insert-citation" title="Insert Citation: cite references from My Library in the selected compound's References field (they join the project's reference list)"><span class="rb-icon">❝</span>Insert Citation</button>
      <div class="rb-col">
        <button data-si="manage-references" data-ic="manage-references" title="Manage References: the project's reference list, to add, edit or delete references">Manage References</button>
      </div>
    </div><div class="rb-label">Citations</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="ref-doi" data-ic="insert-citation" title="Add by DOI: filled in from Crossref (needs the internet); one already on the list is not added twice"><span class="rb-icon">＋</span>Add by DOI</button>
      <div class="rb-col">
        <button data-si="ref-new" title="Add a reference manually">Add Reference…</button>
        <button data-si="ref-import" title="Add the references of a BibTeX (.bib) or RIS (.ris) file, or a text file of them">Import File…</button>
        <button data-si="cite-library" title="Add references from My Library">From My Library…</button>
      </div>
    </div><div class="rb-label">Add</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="ref-delete" disabled data-ic="delete" title="Remove the selected reference from the list; existing citations stay in the text with a warning">Delete Reference</button>
      </div>
    </div><div class="rb-label">Reference</div></div>
  </div>
  <div class="rb-panel" data-si-panel="layout" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="page-setup" data-ic="page-size" title="Page Setup: the paper, the header and footer, and the page numbers of the compiled SI (Project Settings ▸ Page; the journal style chooses the paper)"><span class="rb-icon">▭</span>Page Setup</button>
      <div class="rb-col">
        <div class="rb-fly rb-selgal" data-size="small" data-name="Orientation" data-ic="page-orientation" data-pic="orient" title="Orientation: the pages of the selected section upright (portrait) or on their side (landscape); the pages after it turn back"><select data-si-page="orient">
          <option value="portrait">Portrait</option>
          <option value="landscape">Landscape</option>
        </select></div>
        <div class="rb-fly rb-selgal" data-size="small" data-name="Breaks" data-ic="page-breaks" data-pic="breaks" title="Breaks: start the selected compound or section on a new page (Next Page), or immediately after the preceding content (Continuous)"><select data-si-page="break">
          <option value="nextPage">Section: Next Page</option>
          <option value="continuous">Section: Continuous</option>
        </select></div>
        <div class="rb-fly rb-selgal" data-size="small" data-name="Hyphenation" data-ic="hyphenation" title="Hyphenation: break words at the ends of lines where English allows, in the whole compiled SI (Live Preview, Word document and PDF)"><select data-si-page="hyphen">
          <option value="none">None</option>
          <option value="auto">Automatic</option>
        </select></div>
      </div>
    </div><div class="rb-label">Page Setup</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-fly rb-selgal" data-name="Watermark" data-ic="watermark" data-pic="watermark" data-gal="grid" title="Watermark: add ghosted text behind every page of the compiled SI (exported as a Word watermark)"><select data-si-page="watermark">
        <option value="" hidden>None</option>
        <option value="0">CONFIDENTIAL</option><option value="1">DRAFT</option><option value="2">DO NOT COPY</option><option value="3">SAMPLE</option><option value="4">PRELIMINARY</option><option value="5">NOT FOR DISTRIBUTION</option><option value="6">ASAP</option><option value="7">URGENT</option>
        <option value="other" hidden>Custom</option>
        <option value="custom">Custom Watermark…</option>
        <option value="remove">Remove Watermark</option>
      </select></div>
    </div><div class="rb-label">Page Background</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="styles" data-ic="style-set" title="Styles: the font, size, color, alignment and spacing of the compiled SI's Normal text, headings, compound titles and captions (Project Settings ▸ Styles)">Styles</button>
        <button data-si="heading-numbers" data-ic="numbers-s" title="Heading Numbers: how the headings of the compiled SI are numbered (1, 1.1, S1, A.…), and what goes before and after the number (Project Settings ▸ Headings)">Heading Numbers</button>
        <button data-si="caption-labels" data-ic="insert-caption" title="Caption Labels: customize label text and numbering for figure, table, and scheme captions (Figure S1, Table S2) (Project Settings ▸ Labels)">Caption Labels</button>
      </div>
    </div><div class="rb-label">Styles</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="structure-layout" data-ic="wrap-text" title="Structure Layout: where compounds' structures and figures go by default, and how text wraps around them (Project Settings ▸ Layout)">Structure Layout</button>
      </div>
    </div><div class="rb-label">Arrange</div></div>
  </div>
  <div class="rb-panel" data-si-panel="review" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="spelling" data-ic="spelling" title="Review (F7): go to the next misspelled word or chemistry formatting slip on this page (a formula without subscripts, a solvent written plainly), with its corrections. Chemistry words, abbreviations (MeOH, CDCl₃) and systematic names count as spelled right; right-click an underlined word for the same menu"><span class="rb-icon">✓</span>Review</button>
      <div class="rb-col">
        <button data-si="dictionary" title="Dictionary: the project's own words, and the ones left as written (Project Settings ▸ Dictionary)">Dictionary</button>
      </div>
    </div><div class="rb-label">Proofing</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="new-comment" data-ic="comment" title="New Comment: add a note to the text at the cursor in the Live Preview. Check Flag for checking to mark it as a flag: it appears on the SI page field (or nearest heading) and is counted until resolved. Type @ followed by a name to mention someone"><span class="rb-icon">💬</span>New Comment</button>
      <div class="rb-col">
        <button data-si="comment-prev" title="Go to the flag or comment before this one in the Live Preview">◀ Previous</button>
        <button data-si="comment-next" title="Go to the next flag or comment in the Live Preview">Next ▶</button>
      </div>
      <div class="rb-col">
        <button data-si="show-comments" data-ic="show-comments" aria-pressed="true" title="Show the flags and comments beside the Live Preview's pages, or hide them">Show Comments</button>
        <button data-si="show-resolved" aria-pressed="false" title="Also show resolved flags and comments in gray (click Reopen on a card to reopen it)">Show Resolved</button>
      </div>
    </div><div class="rb-label">Comments</div></div>
    <div class="rb-group" data-si-shared hidden><div class="rb-row">
      <button class="rb-big" data-si="review-pane" data-ic="review-pane" aria-pressed="true" title="Reviewing Pane: every conflict and every change others made in this shared project, with who made it, when, and what it was before"><span class="rb-icon">☰</span>Reviewing Pane</button>
      <div class="rb-col">
        <label class="rb-field" title="How others’ changes show on the page: All Markup (who changed it, and to what), Simple Markup (a bar beside each changed field), No Markup">Display <select data-si-review="display" aria-label="Display for Review">
          <option value="all">All Markup</option><option value="simple">Simple Markup</option><option value="none">No Markup</option>
        </select></label>
        <label class="rb-field" title="Whose changes are listed, and accepted or rejected with Accept All Shown and Reject All Shown">Show <select data-si-review="who" aria-label="Reviewers"><option value="">All Reviewers</option></select></label>
      </div>
    </div><div class="rb-label">Tracking</div></div>
    <div class="rb-group" data-si-shared hidden><div class="rb-row">
      <button class="rb-big" data-si="review-accept" title="Accept, and go to the next: use the other person’s version of a conflict, or mark a change as seen"><span class="rb-icon">✓</span>Accept</button>
      <button class="rb-big" data-si="review-reject" title="Reject, and go to the next: keep your version of a conflict, or put back what was there before a change"><span class="rb-icon">✗</span>Reject</button>
      <div class="rb-col">
        <button data-si="review-accept-all" title="Accept every conflict and change listed for the reviewers chosen in Show">Accept All Shown</button>
        <button data-si="review-reject-all" title="Reject every conflict and change listed for the reviewers chosen in Show">Reject All Shown</button>
      </div>
      <div class="rb-col">
        <button data-si="review-prev" title="Go to the conflict or change before this one">◀ Previous</button>
        <button data-si="review-next" title="Go to the next conflict or change">Next ▶</button>
      </div>
    </div><div class="rb-label">Changes</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="warnings" data-ic="check-structure" title="Every automatic warning in the project (HRMS, NMR, yields, spectra, IDs), by compound: ignore, restore or turn off"><span class="rb-icon">⚠</span>Warnings</button>
      <button class="rb-big" data-si="review-warnings" data-ic="review-warnings" title="Review Warnings: go through them one at a time: ignore each, or turn that type off"><span class="rb-icon">⚠</span>Review Warnings</button>
      <button class="rb-big" data-si="review-suggestions" data-ic="review-suggestions" title="Review Suggestions: values that were read but aren’t certain, each with its original lines: accept, reject or edit"><span class="rb-icon">?</span>Review Suggestions</button>
      <button class="rb-big" data-si="manuscript-check" data-ic="si-check" title="Manuscript Check: compare the manuscript (Word or PDF) with the SI: compounds missing from the SI, and yields, ee and dr that differ"><span class="rb-icon">⇄</span>Manuscript Check</button>
    </div><div class="rb-label">Checks</div></div>
  </div>
  <div class="rb-panel" data-si-panel="view" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="live-preview" data-ic="print-preview" aria-pressed="true" title="Live Preview (Ctrl+Shift+L): the whole SI as it prints, beside the page, with the selected page in view; type in it to change the fields"><span class="rb-icon">◧</span>Live Preview</button>
      <div class="rb-col">
        <button data-si="view-multiple" aria-pressed="false" title="Multiple Pages: the Live Preview's pages two side by side in each row (choose it again for one)">Multiple Pages</button>
        <button data-si="show-marks" aria-pressed="false" title="Show/Hide ¶: paragraph marks, spaces and tabs in the Live Preview. They show on screen only, never in print">Show/Hide ¶</button>
        <button data-si="nav-pane" data-ic="nav-pane" aria-pressed="true" title="Navigation Pane: the list of sections and compounds at the left (hide it for more room)">Navigation Pane</button>
      </div>
      <div class="rb-col">
        <button data-si="page-collapse" aria-pressed="false" title="Hide SI Page: the Live Preview fills the width, for working in it (choose it again, or the arrow on the divider, to show the page)">Hide SI Page</button>
        <label class="rb-check" title="Ruler: the indents and tab stops of the paragraph the cursor is in, above the Live Preview, to drag and click"><input type="checkbox" data-si="view-ruler" /> <span>Ruler</span></label>
      </div>
    </div><div class="rb-label">Show</div></div>
  </div>
  <div class="rb-panel" data-si-panel="ms" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-ms="ms-add" data-ic="file-open" title="Add the manuscript (PDF or Word .docx) and its ChemDraw files (.cdxml or .cdx) to the project’s manuscript folder; they are never printed"><span class="rb-icon">＋</span>Add Files…</button>
      <div class="rb-col">
        <button data-si-ms="ms-add-doc" title="Add a document open in Chemweave, saved into the manuscript folder as a Word file as it is now">Add Open Document…</button>
        <button data-si-ms="ms-remove" data-ic="delete" title="Move the selected file to the project Trash (restore from Project ▸ Trash or Undo)">Remove File</button>
      </div>
    </div><div class="rb-label">Files</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-ms="ms-check" data-ic="refresh" title="Read the files again and compare them with the SI"><span class="rb-icon">⟳</span>Check Again</button>
      <div class="rb-col">
        <label class="rb-field" title="Which results the list shows">Show <select data-si-ms="ms-filter">
          <option value="problems">Problems Only</option><option value="notes">Problems and Notes</option><option value="all">All Results</option>
        </select></label>
        <button data-si-ms="ms-dismissed" aria-pressed="false" title="Also list the results you dismissed (select one and click Restore to bring it back)">Show Dismissed</button>
      </div>
    </div><div class="rb-label">Check</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-ms="ms-dismiss" title="Hide the selected result, with a reason: it comes back if the values it is about change">Dismiss…</button>
        <button data-si-ms="ms-restore" title="Bring back the selected dismissed result">Restore</button>
      </div>
    </div><div class="rb-label">Result</div></div>
  </div>
  <div class="rb-panel" data-si-panel="dash" hidden>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-dash="columns" title="Choose the fields shown as columns (NMR and spectra count as one each)"><span class="rb-icon">▥</span>Columns…</button>
      <div class="rb-col">
        <label class="rb-field" title="Which compounds the dashboard shows">Show <select data-si-dash="filter">
          <option value="all">All Compounds</option><option value="incomplete">Incomplete Only</option><option value="flagged">Flagged Only</option><option value="warnings">With Warnings Only</option>
        </select></label>
        <button data-si-dash="split" aria-pressed="false" title="One NMR column per nucleus and one spectrum column per type, rather than one column each">Split by Nucleus</button>
        <button data-si-dash="compact" aria-pressed="false" title="Icons only, without the structures or the short summaries: more compounds fit">Compact</button>
      </div>
    </div><div class="rb-label">View</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-dash="colors" title="The color of each kind of cell (filled, missing, flagged, a warning…), for this project">Status Colors…</button>
        <button data-si-dash="refresh" title="Calculate every compound's state and warnings again">Refresh</button>
      </div>
    </div><div class="rb-label">Dashboard</div></div>
  </div>
  <div class="rb-panel" data-si-panel="spectrum" hidden>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-spectrum="up" data-ic="move-up" title="Print the selected spectrum file before the one before it">Move Up</button>
        <button data-si-spectrum="down" data-ic="move-down" title="Print the selected spectrum file after the one after it">Move Down</button>
        <button data-si-spectrum="auto" title="Print this compound's spectra in the usual order again (¹H, ¹³C, ¹⁹F, other nuclei, 2D NMR, HPLC/SFC, IR, other)">Automatic Order</button>
      </div>
    </div><div class="rb-label">Order</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-spectrum="scope-page" aria-pressed="true" title="The settings below change only this page of the PDF">This Page</button>
        <button data-si-spectrum="scope-file" aria-pressed="false" title="The settings below change every page of the PDF (a page's own settings still win)">Every Page of the File</button>
      </div>
      <div class="rb-col">
        <button data-si-spectrum="reset" data-ic="undo" title="Reset this spectrum to inherit all settings from the Spectra section (a manually dragged box stays in place)">Use Section Settings</button>
        <button data-si-spectrum="reset-place" title="The structure box back in its corner, and the ID and caption back under the structure">Reset Box Position</button>
        <button data-si-spectrum="section" title="The Spectra section's page: how every spectrum is printed unless it says otherwise">Spectra Section…</button>
      </div>
    </div><div class="rb-label">Settings</div></div>
  </div>
  <div class="rb-panel" data-si-panel="scheme" hidden>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-scheme="paste" data-ic="paste" title="The copied structure (from ChemDraw or Chemweave) in the selected box">Paste Structure</button>
      </div>
    </div><div class="rb-label">Structure</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si-scheme="add-start" title="A new starting material (after the selected one)">Add Starting Material</button>
        <button data-si-scheme="add-product" title="A new product of the selected step (after the selected one)">Add Product</button>
        <button data-si-scheme="add-step" title="A new step (an arrow with its conditions and a product) after the selected one">Add Step</button>
      </div>
      <div class="rb-col">
        <button data-si-scheme="move-left" title="Move the selected box left">Move Left</button>
        <button data-si-scheme="move-right" title="Move the selected box right">Move Right</button>
        <button data-si-scheme="step-left" title="Move the selected step (its arrow, conditions and products) before the step before it">Move Step Left</button>
      </div>
      <div class="rb-col">
        <button data-si-scheme="remove" data-ic="delete" title="Remove the selected box from the scheme (its structure moves to Trash)">Remove</button>
        <button data-si-scheme="remove-step" title="Remove the selected step from the scheme (its arrow, conditions, and products)">Remove Step</button>
        <button data-si-scheme="step-right" title="Move the selected step after the step after it">Move Step Right</button>
      </div>
    </div><div class="rb-label">Boxes and Steps</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-scheme="mark-compound" data-ic="si-compound" title="Mark as Compound: the selected box gets a compound page (an ID from the ID table, and data) showing its structure"><span class="rb-icon">◈</span>Mark as Compound</button>
      <div class="rb-col">
        <button data-si-scheme="show-compound" data-ic="link" title="The selected box shows one of this scheme page's compounds">Show Compound…</button>
        <button data-si-scheme="open-compound" title="Open the compound page the selected box shows">Open Compound</button>
        <button data-si-scheme="unlink" title="The selected box stops showing its compound (the compound page stays; the box keeps a copy of the structure)">Unlink</button>
      </div>
    </div><div class="rb-label">Compound</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-scheme="insert-structure" data-ic="structure" title="Draw a structure to put in the conditions you are typing in (or the selected step's conditions above the arrow); it prints at the Layout's size for structures in the conditions"><span class="rb-icon">⌬</span>Insert Structure</button>
      <div class="rb-col rb-tight">
        <div class="rb-row">
          <button class="rb-icon-btn" data-si-scheme="align" data-arg="left" data-ic="align-left" title="Align the selected conditions left" aria-label="Align Left">⇤</button>
          <button class="rb-icon-btn" data-si-scheme="align" data-arg="center" data-ic="align-hcenter" title="Center the selected conditions" aria-label="Center">↔</button>
          <button class="rb-icon-btn" data-si-scheme="align" data-arg="right" data-ic="align-right" title="Align the selected conditions right" aria-label="Align Right">⇥</button>
        </div>
        <button data-si-scheme="align" data-arg="" title="The selected conditions follow the scheme's Layout">As in Layout</button>
      </div>
    </div><div class="rb-label">Conditions</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si-scheme="layout" data-ic="layout" title="The scheme's layout: text size, arrows, structures in the conditions (70 % to start), IDs and yields, size and fit; for this scheme or every scheme of the project"><span class="rb-icon">▤</span>Layout…</button>
    </div><div class="rb-label">Layout</div></div>
  </div>
  <div class="rb-panel" data-si-panel="home">
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col rb-paste">
        <button class="rb-big" data-si="paste" data-ic="paste" title="Paste (Ctrl+V): the copied text where you are typing, on the SI page or in the Live Preview, with its bold, italics, underline, sub- and superscripts"><span class="rb-icon">📋</span>Paste</button>
        <button class="rb-paste-more" data-si-paste-menu aria-haspopup="menu" aria-label="Paste options" title="Paste options: Keep Source Formatting, Keep Text Only (Ctrl+Shift+V), or Paste as Picture (a new figure in the Custom section)"><svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true"><path d="M1.5 3h7L5 7.5z" fill="currentColor"/></svg></button>
      </div>
      <div class="rb-col">
        <button data-si="cut" data-ic="cut" title="Cut (Ctrl+X): the selected text">Cut</button>
        <button data-si="copy" data-ic="copy" title="Copy (Ctrl+C): the selected text">Copy</button>
        <button data-si-paint data-ic="format-painter" aria-pressed="false" title="Format Painter: copy formatting from the selected text in the Live Preview to the text you click or drag over next. Double-click to keep painting until Esc">Format Painter</button>
      </div>
    </div><div class="rb-label">Clipboard</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="new-compound" data-ic="compound" title="A new compound page in the selected Data section, after the selected compound (Ctrl+Shift+N)"><span class="rb-icon">⬡</span>New Compound</button>
      <button class="rb-big" data-si="new-section" data-ic="section" title="A new section: a Data section holds compounds; a Custom section holds text (and sub-sections); an Attachment section a PDF or picture; an X-ray structure a crystal structure from its CIF"><span class="rb-icon">▤</span>New Section</button>
    </div><div class="rb-label">New</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="rename" title="Rename the selected section or scheme page (F2 in the tree)">Rename</button>
        <button data-si="duplicate" title="Copies of the selected compound or scheme page, with the fields you choose (never its spectra, files, manual ID or flags): to start analogs">Duplicate…</button>
        <button data-si="delete" data-ic="delete" title="Move the selected compound, scheme page, or section to the project Trash (Delete key in the tree); restore from Project ▸ Trash">Delete</button>
      </div>
    </div><div class="rb-label">Organize</div></div>
    ${fontGroupHtml('si')}
    <div class="rb-group si-para-group"><div class="rb-row">
      <div class="rb-col">
        <div class="rb-pair">
          <button class="rb-sq rb-iconbtn" data-si-para="left" title="Align Left (the paragraphs selected in the Live Preview)" aria-label="Align Left">${RIBBON_ICONS['doc-align-left']}</button>
          <button class="rb-sq rb-iconbtn" data-si-para="center" title="Center (the paragraphs selected in the Live Preview)" aria-label="Center">${RIBBON_ICONS['doc-align-center']}</button>
          <button class="rb-sq rb-iconbtn" data-si-para="right" title="Align Right (the paragraphs selected in the Live Preview)" aria-label="Align Right">${RIBBON_ICONS['doc-align-right']}</button>
          <button class="rb-sq rb-iconbtn" data-si-para="justify" title="Justify: both edges straight (the paragraphs selected in the Live Preview)" aria-label="Justify">${RIBBON_ICONS['doc-justify']}</button>
        </div>
        <div class="rb-pair">
          <span class="rb-split">
            <button class="rb-sq rb-iconbtn" data-si-para="bullets" aria-pressed="false" title="Bullets (the paragraphs selected in the Live Preview; choose it again to take them off)" aria-label="Bullets">${RIBBON_ICONS['doc-bullets']}</button>
            <select class="rb-mini rb-drop" data-si-para="bulletlib" data-list-picker="bullets" title="Bullet Library: the bullet for the selected list items" aria-label="Bullet Library"></select>
          </span>
          <span class="rb-split">
            <button class="rb-sq rb-iconbtn" data-si-para="numbering" aria-pressed="false" title="Numbering (the paragraphs selected in the Live Preview; choose it again to take it off)" aria-label="Numbering">${RIBBON_ICONS['doc-numbering']}</button>
            <select class="rb-mini rb-drop" data-si-para="multilevel" data-list-picker="multilevel" title="Multilevel List: how each level of the selected numbered list is numbered (Increase and Decrease Indent change the level)" aria-label="Multilevel List"></select>
          </span>
          <button class="rb-sq rb-iconbtn" data-si-para="outdent" title="Decrease Indent (a list item: one level out)" aria-label="Decrease Indent">${RIBBON_ICONS['doc-outdent']}</button>
          <button class="rb-sq rb-iconbtn" data-si-para="indent" title="Increase Indent (a list item: one level in)" aria-label="Increase Indent">${RIBBON_ICONS['doc-indent']}</button>
          <select data-si-para="line" title="Line Spacing (the paragraphs selected in the Live Preview)" aria-label="Line Spacing">
            <option value="" hidden>Line Spacing</option><option value="1">Single</option><option value="1.15">1.15</option><option value="1.5">1.5</option><option value="2">Double</option>
          </select>
          <button class="rb-sq" data-si-para="tabs" title="Tabs: the tab stops of the paragraphs selected in the Live Preview (left, center, right or decimal, with leaders), or click the ruler (View ▸ Ruler)">Tabs…</button>
        </div>
      </div>
    </div><div class="rb-label">Paragraph</div><button class="rb-launch" data-si-para="box" title="Paragraph settings: alignment, indents, spacing before and after, line spacing, page breaks, Keep with next and Keep lines together (the paragraphs selected in the Live Preview)" aria-label="Paragraph settings">${DIALOG_LAUNCHER_ICON}</button></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="find" data-ic="find" title="Find (Ctrl+F): search text anywhere in the SI and highlight matches in the Live Preview; press Enter for the next match">Find</button>
        <button data-si="replace" title="Replace (Ctrl+H): replace matching text in its source fields one at a time or all at once (one Undo step); auto-generated text and general procedures are left unchanged">Replace…</button>
      </div>
      <div class="rb-col">
        <button data-si="go-to" data-ic="doc-go-to" title="Go To (Ctrl+G): a page of the compiled SI by its number, or a compound by its ID">Go To…</button>
        <button data-si="select-all" data-ic="doc-select" title="Select All (Ctrl+A): all the text where you are typing (a box on the SI page, or the whole Live Preview)">Select All</button>
      </div>
    </div><div class="rb-label">Editing</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="paste-structure" data-ic="paste" title="The structure copied in ChemDraw or Chemweave (or a molfile) as the compound's structure. Ctrl+V on the structure picture does the same">Paste Structure</button>
        <button data-si="structure-from-name" title="Structure from Name: the selected compound's structure from a name, SMILES or CAS RN (asks before replacing a structure it has); one step of Undo">Structure from Name</button>
        <button data-si="structure-to-name" title="Structure to Name: the IUPAC name of the selected compound (or of every compound of the selected Data section that has no name), generated offline. Given only when the name converts back to the same structure; the namer (about 14 MB) downloads on first use">Structure to Name</button>
      </div>
    </div><div class="rb-label">Structure</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="compile-doc" data-ic="cover-page" title="Make the Supporting Information as a document you can edit: cover, contents, sections, procedures and compound data. The project itself is not changed."><span class="rb-icon">▤</span>Compile to Document</button>
      <button class="rb-big" data-si="compile-pdf" data-ic="export-pdf" title="Compile the Supporting Information and save it as a PDF (it also opens as a document)"><span class="rb-icon">⎙</span>Compile to PDF</button>
    </div><div class="rb-label">Compile</div></div>
  </div>
  <div class="rb-panel" data-si-panel="project" hidden>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="move-up" title="Move the selected compound or section up (Alt+↑): compound IDs follow the order. Rows can also be dragged in the tree">▲ Move Up</button>
        <button data-si="move-down" title="Move the selected compound or section down (Alt+↓)">▼ Move Down</button>
        <button data-si="move-to" title="Move the selected compound to another Data section or into or out of a scheme page, or the selected section into or out of a Custom section">Move To…</button>
      </div>
      <div class="rb-col">
        <button data-si="trash" title="The project's Trash: put deleted sections, compounds, scheme pages and files back, or empty it.">Trash…</button>
        <button data-si="apply-fields" title="Give every compound of the section the section's fields, in the section's order">Apply Section Fields</button>
      </div>
    </div><div class="rb-label">Arrange</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="id-table" data-ic="compound-number" title="The ID table of the selected Data section: compound IDs follow the compounds' order"><span class="rb-icon">#</span>ID Table</button>
      <div class="rb-col">
        <button data-si="fill-pattern" title="Fill the ID table from a pattern: 3a, 3b, 3c… or S1, S2, S3…">Fill from Pattern…</button>
        <button data-si="pages-for-ids" title="A blank compound page for each ID in the table that has none yet">Add Pages for IDs</button>
        <button data-si="manual-id" title="Give the selected compound an ID of its own (it still uses up its row of the table)">Manual ID…</button>
      </div>
    </div><div class="rb-label">Compound IDs</div></div>
    <div class="rb-group"><div class="rb-row">
      <div class="rb-col">
        <button data-si="from-library" title="A new compound page with a compound from your Compound Library (its structure and name)">From Compound Library…</button>
        <button data-si="to-library" title="Keep the structures of this section's compounds in your Compound Library, with their SI IDs and this project as where they appear">Add to Compound Library</button>
      </div>
      <div class="rb-col">
        <button data-si="name-pubchem" title="Name from PubChem: look the selected compound up in PubChem (by its InChIKey, which is all that is sent, and only when you click) and fill in its IUPAC name, which stays editable. Needs the internet; finds only compounds already in PubChem">Name from PubChem</button>
      </div>
    </div><div class="rb-label">Library</div></div>
    <div class="rb-group"><div class="rb-row">
      <button class="rb-big" data-si="project-settings" title="The project's title and journal style, and the HRMS tolerance"><span class="rb-icon">⚙</span>Project Settings…</button>
      <div class="rb-col">
        <button data-si="snapshot" title="Save Snapshot: a zipped copy of the whole project, kept in a “Snapshots” folder beside the project file, for milestones such as the submitted version">Save Snapshot…</button>
        <button data-si="save-snapshot-docx" title="Save Word Snapshot: the whole SI compiled and saved now as “(project file name) (Snapshot).docx” beside the project file, a backup you can open in Word if the project can't be opened. It is also saved every 5 minutes while the project changes, and when the project closes">Save Word Snapshot</button>
        <button data-si="save-no-history" title="Save a Copy Without History: the project as it is now in another project file, for sending to a journal or someone else. Earlier versions, who changed what, and what was permanently deleted are left out; the project itself keeps them">Save a Copy Without History…</button>
      </div>
      <div class="rb-col">
        <button data-si="reload" data-ic="refresh-all" title="Reload the project file as last saved (for example, after cloud sync brought external changes); asks before discarding unsaved changes">Reload Project</button>
      </div>
    </div><div class="rb-label">Manage</div></div>
  </div>
`;

/** Short names for a spectrum's or file's values in its row (their full names are in the tooltip). */
const ATT_SHORT: Record<string, string> = { title: 'Header', struct_caption: 'Caption', label: 'Label' };

/** The extensions a pasted picture, or the original kept beside it, can have. */
const PASTED_EXTS = ['svg', 'png', 'jpg', 'jpeg', 'emf', 'cdxml', 'pdf'];

/** Whether a section keeps a figure's entry. */
const hasFigure = (x: SiSection, id: string): boolean => !!x.data.figures && typeof x.data.figures === 'object' && !Array.isArray(x.data.figures) && Object.hasOwn(x.data.figures, id);

/** What in a selection is no plain text: a mention, a citation, a structure, a figure's or table's tag. */
const NOT_PLAIN = ':not(b, i, u, sub, sup, strong, em, span:not([class]), br, div:not(.si-object, .si-object-line, [data-figure], [data-table], [data-image]))';
/**
 * The paragraphs of text taken from a box, the last first (so that changing one leaves the places of those
 * still to come): its lines, and what stands beside them in none (a box's first line can).
 */
function* paragraphsIn(copy: HTMLElement): Generator<Range> {
  // (one range for them all, moved: the browser keeps every range of a page right at each change, so thousands of them took seconds)
  const r = document.createRange(), nodes = [...copy.childNodes], isLine = (n: Node): boolean => n instanceof HTMLElement && n.tagName === 'DIV';
  for (let i = nodes.length - 1; i >= 0; i--) {
    if (isLine(nodes[i])) { r.selectNodeContents(nodes[i]); yield r; continue; }
    const last = i;
    while (i > 0 && !isLine(nodes[i - 1])) i--; // bounded: i goes down
    r.setStartBefore(nodes[i]);
    r.setEndAfter(nodes[last]);
    yield r;
  }
}

/** The text in a selection, or in a copy of one, in order. */
function textIn(at: Range | HTMLElement): Text[] {
  const root = at instanceof Range ? at.commonAncestorContainer : at;
  if (root instanceof Text) return [root];
  const out: Text[] = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.nodeValue && (at instanceof HTMLElement || at.intersectsNode(n))) out.push(n as Text);
  return out;
}
/** The line of a text box, or of a copy from one, that a place is in (null: in none of its own, as a box's first line can be). */
function lineAt(n: Node, top?: HTMLElement): Node | null {
  for (let x: Node | null = n; x && x !== top && !(x instanceof HTMLElement && x.classList.contains('si-rich')); x = x.parentNode) if (x.nodeName === 'DIV') return x;
  return null;
}

/**
 * The first character of the paragraphs in `r`, with the spaces after it, left where it is: taken out of the changed
 * copy of them, and out of `r`. A paragraph that is no more than that is left out whole, and the next one's is then
 * the first. False when that character is itself lowered, raised or put in italics by the change.
 */
function leaveFirst(r: Range, copy: HTMLElement): boolean {
  const was = textIn(r).map((n) => ({ n, from: n === r.startContainer ? r.startOffset : 0 }));
  let gone = 0;
  // (where the text not taken out begins, in the box)
  const place = (): [Text, number] | null => {
    let k = gone;
    for (const { n, from } of was) { if (k < n.length - from) return [n, from + k]; k -= n.length - from; }
    return null;
  };
  for (;;) { // bounded: each turn takes a paragraph out of the copy, or ends
    const words = textIn(copy), at = place();
    if (!words.length || !at) return true;
    const line = lineAt(words[0], copy), other = words.findIndex((n) => lineAt(n, copy) !== line);
    // (the last one alone: put back in its own paragraph, nothing need stay)
    if (other < 0) { if (gone && line instanceof HTMLElement) copy.replaceChildren(...line.childNodes); return true; }
    if (words[0].parentElement?.closest('sub, sup') && !at[0].parentElement?.closest('sub, sup')) return false;
    if (italicAt(words[0]) && !italicAt(at[0])) return false;
    let size = [...words[0].data][0].length, end: [Text, number] = at;
    for (const [i, n] of words.slice(0, other).entries()) {
      while (size < n.length && !n.data[size].trim()) size++; // bounded: size grows to the end of the text
      const from = place();
      if (from) end = [from[0], from[1] + size];
      gone += size;
      n.deleteData(0, size);
      if (n.length) break;
      // (what is then empty goes, or the browser would put a blank paragraph in for it)
      let x: Node = n;
      while (x.parentNode && x.parentNode !== copy && x.parentNode !== line && x.parentNode.childNodes.length === 1) x = x.parentNode; // bounded: up to the paragraph
      const breaks = breaksBetween(n, words[i + 1], copy).length;
      x.parentNode?.removeChild(x);
      size = 0;
      if (breaks) break;
    }
    const left = textIn(copy)[0], to = place();
    if (!left || !to) return true;
    if (lineAt(left, copy) === line) {
      // (a line break right after it stays with it: put back at the start of a paragraph, the browser makes two of it)
      const [stay] = breaksBetween(end[0], to[0], r.commonAncestorContainer);
      if (stay) { breaksBetween(null, left, copy)[0]?.remove(); r.setStartAfter(stay); } else r.setStart(to[0], to[1]);
      return true;
    }
    let top: Node = left;
    while (top.parentNode && top.parentNode !== copy) top = top.parentNode; // bounded: up to the copy
    while (top.previousSibling) top.previousSibling.remove(); // bounded: each turn takes one away
    r.setStart(to[0], to[1]);
  }
}

/** The line breaks in `root` after `from` (its start when null) and before `to`. */
function breaksBetween(from: Node | null, to: Node, root: Node): HTMLElement[] {
  const is = (a: Node, b: Node): boolean => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (!(root instanceof HTMLElement)) return [];
  // (from there on only: a long selection asks this for each of its paragraphs)
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT), out: HTMLElement[] = [];
  if (from && root.contains(from)) walk.currentNode = from;
  for (let n = walk.nextNode(); n && n !== to && is(n, to); n = walk.nextNode()) if (n instanceof HTMLElement && n.tagName === 'BR') out.push(n); // bounded: each turn goes on in the text
  return out;
}

/** Whether what is typed in Go To reads as a page number of the project: with its prefix ("ESI-3", "Siv") or an S, or the number alone. */
function isPageNumber(typed: string, v: { number_prefix: string; number_style: string }): boolean {
  const w = typed.toLowerCase(), prefix = v.number_prefix.trim().toLowerCase();
  const num = prefix && w.startsWith(prefix) ? w.slice(prefix.length).trim() : w.replace(/^s(?=\d)/, '');
  return /^\d+$/.test(num) || (v.number_style !== '1' && !!num && /^m{0,4}(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(num));
}

/** The files offered by Insert ▸ HRMS Report (any file can still be dragged in). */
const REPORT_EXTS = ['pdf', 'csv', 'tsv', 'txt', 'tab', 'asc', 'xy', 'dat', 'prn', 'xlsx', 'mzml', 'mzxml', 'mzdata', 'xml', 'mgf', 'jdx', 'dx', 'jcamp', 'jcm', 'cdf', 'nc', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp', 'gif', 'svg'];

export class SiMode {
  private pane: HTMLDivElement;
  private ribbon: HTMLDivElement;
  private tree: HTMLDivElement;
  private page: HTMLDivElement;
  private tab: Tab | null = null;
  private report: IdReport | null = null;
  private boxes: SiRichBox[] = [];
  /** Tables', figures' and schemes' labels ("Table S1"), as the compiled SI numbers them. */
  private objLabels = new Map<string, string>();
  /** The labels, and the numbered ones each table and figure gets without a typed one (its Label box's placeholder), by kind and id (labelKey): a figure and a table of an older project can share an id, and each has its own label. */
  private kindLabels = new Map<string, string>();
  private kindAutoLabels = new Map<string, string>();
  private labelsRead = false;
  private tables: SiTableEditor[] = [];
  private figures: SiFigureEditor[] = [];
  private shownKey = '';
  private analyzed = new Map<string, Awaited<ReturnType<SiModeHost['analyze']>>>();
  /** What is kept for each project open (two projects in two tabs never share any of it). */
  private keptOf = new WeakMap<SiProject, Kept>();
  private kept(p: SiProject): Kept {
    let k = this.keptOf.get(p);
    if (!k) {
      k = { mols: new Map(), warnings: new Map(), reportData: new Map(), reportMatches: new Map(), loading: false, thumbs: new Map(), urls: [], lines: new Map(), queue: Promise.resolve(), failed: 0, held: [], heldCount: 0, isLacking: false, typed: this.typedOf(p), isDropped: false, labels: null, typedHrms: null, projectWarnings: [], stale: true, busy: false, timer: 0, undone: new Map() };
      this.keptOf.set(p, k);
      // pages of an attached PDF found to be undrawable (or drawable again) when it was compiled or
      // previewed: the compounds' warnings again, once the compile is done with them (a section's
      // PDF: the project's own warnings)
      let soon = 0;
      p.onUndrawnPages = (id) => {
        if (!p.compounds.some((c) => c.id === id)) { this.kept(p).stale = true; this.projectChecksSoon(p); }
        clearTimeout(soon);
        soon = window.setTimeout(() => {
          if (this.project !== p) return;
          this.check();
          this.renderTree();
          this.paintWarnings();
          this.status();
          this.dashRedraw?.();
        }, 50);
      };
    }
    return k;
  }
  /** The project shown: `mols`, `warnings`, `reportData` and `reportMatches` are its own. */
  private use(p: SiProject): void {
    const k = this.kept(p);
    this.mols = k.mols;
    this.warnings = k.warnings;
    this.reportData = k.reportData;
    this.reportMatches = k.reportMatches;
  }
  /** Compounds' structures as last read (compound id → molfile) of the project shown, and what the checks read from each molfile. */
  private mols = new Map<string, string>();
  private facts = new Map<string, MolFacts | null>();
  /** Every warning of each compound of the project shown (dismissed too), as last worked out. */
  private warnings = new Map<string, SiWarning[]>();
  /** What saves the plain inputs of the page shown, when one holds text not saved yet. */
  private flushers: (() => void)[] = [];
  /** Counts the pages drawn (what a page reads later is dropped when another page has been drawn since). */
  private drawn = 0;
  /** Redraws the compound page's header (ID, name, how complete) in place. */
  private headPaint: (() => void) | null = null;
  /** Dismissed warnings are listed too (with Restore). */
  private showDismissed = false;

  private mentionTip: MentionTip;

  private readonly host: SiModeHost;

  constructor(app: SiModeHost) {
    // (what a change left undone is said with the command's own message, not over it: sayLeftUndone)
    this.host = Object.create(app, {
      flash: {
        value: (msg: string, ms?: number, action?: { label: string; run: () => void }): void => {
          const left = this.leftToSay;
          this.leftToSay = '';
          if (left) app.flash(`${msg} ${left}`, Math.max(ms ?? 0, 10000), action); else app.flash(msg, ms, action);
        }, writable: true, configurable: true,
      },
    }) as SiModeHost;
    const work = document.querySelector('#work')!;
    this.pane = el('div');
    this.pane.id = 'si-pane';
    this.pane.className = 'si-only';
    this.pane.hidden = true;
    // (View ▸ Navigation Pane, as last left)
    try { if (localStorage.getItem('si.navPane') === 'off') this.pane.classList.add('si-tree-off'); } catch { /* (shown) */ }
    this.tree = el('div', 'si-tree');
    this.tree.setAttribute('role', 'tree');
    this.tree.setAttribute('aria-label', 'Sections and compounds');
    this.page = el('div', 'si-page');
    // (in a narrow window each field's name goes above it, so its boxes get the page's width)
    if (typeof ResizeObserver !== 'undefined') { const o = new ResizeObserver(() => { const w = this.page.clientWidth; if (w) this.page.classList.toggle('si-narrow', w < 560); if (w) this.page.classList.toggle('si-mid', w >= 560 && w < 900); this.edgesNow(); }); o.observe(this.page); o.observe(this.pane); }
    this.live = this.livePane();
    this.wirePageScroll();
    let collapsed = false;
    try { collapsed = localStorage.getItem('si.pageCollapsed') === 'on'; } catch { /* (shown) */ }
    this.setPageCollapsed(collapsed, false);
    this.pane.append(this.tree, this.page, this.live.el, this.treeGrip());
    work.append(this.pane);
    // a compound's ID in the text shows its structure when the mouse rests on it
    this.mentionTip = new MentionTip(this.pane, (id) => this.structureTip(id));
    this.ribbon = el('div', 'ribbon tabbed si-ribbon si-only');
    this.ribbon.id = 'si-ribbon';
    this.ribbon.setAttribute('role', 'toolbar');
    this.ribbon.setAttribute('aria-label', 'SI Project');
    this.ribbon.hidden = true;
    this.ribbon.innerHTML = RIBBON;
    showLengthUnits(this.ribbon);
    onLengthUnit(() => { if (this.activeTable) this.tableState(this.activeTable); if (this.activeFigure) this.figureChosen(this.activeFigure); if (this.paraBox?.box.open) this.paraBox.update(); });
    // what SI Project mode is, behind an "i" at the right of the tab row (where Canvas mode's warnings are)
    this.ribbon.querySelector('.rb-tabs')!.append(infoIcon('SI Project mode builds a Supporting Information from its sections, compounds and references; the Live Preview shows it as it compiles. An SI project is one file (.chemsi, a zip of the project’s folder): Save (Ctrl+S) or AutoSave keeps it up to date. Select a section or a compound on the left, or the project’s name for its cover page, table of contents and text block.', 'si-mode-info'));
    // (Bullets ▾ and Numbering ▾ offer Document mode's bullet library and number formats)
    fillListPickers(this.ribbon);
    // (once the ribbon is there as well as the pane: typing is watched in both)
    this.watchTyping();
    this.viewState();
    // (Wrap Text's gallery, as Document mode's: made here, the SI ribbon coming after the others were)
    buildSelectGalleries(this.ribbon);
    // the shared Font group (G5-26, R13): what SI text cannot hold is greyed with the reason
    paintCanRun(this.ribbon.querySelectorAll<HTMLButtonElement>('.rb-font-group button[data-si-fmt]'), 'siFmt', (c) => (SI_FONT_OFF.includes(c) ? SI_FONT_REASON : null));
    for (const el of this.ribbon.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-si-para], [data-si-paint], [data-si-pv]')) el.disabled = true;
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-pv]')) { b.dataset.tip = b.title; b.title = `${b.title}\n\n${SI_PV_REASON}`; }
    siFontBoxes(this.ribbon, defaultStyles().Normal);
    // Bold, Italic… show whether the text being typed has them
    document.addEventListener('selectionchange', () => {
      if (this.ribbon.hidden || !this.typing || document.activeElement !== this.typing) return;
      for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('button[data-si-fmt]')) {
        const c = b.dataset.siFmt!;
        if (['bold', 'italic', 'underline', 'subscript', 'superscript'].includes(c)) b.setAttribute('aria-pressed', String(document.queryCommandState(c)));
      }
    });
    for (const b of this.ribbon.querySelectorAll('[data-si="live-preview"]')) b.setAttribute('aria-pressed', String(this.liveOn));
    const docRibbon = document.querySelector('#doc-ribbon');
    if (docRibbon) docRibbon.after(this.ribbon); else document.body.prepend(this.ribbon);
    // (the ribbon's buttons leave the typing where it is: formatting and table commands act there)
    // (not while the ribbon is being edited with its gear: a press there starts dragging the button)
    // (but the Font and Size boxes take the typing: a font or size is typed into them)
    this.ribbon.addEventListener('mousedown', (e) => { if (!this.ribbon.classList.contains('rb-live') && !(e.target as HTMLElement).closest('input.rb-text') && (e.target as HTMLElement).closest('[data-si-fmt], [data-si-tbl], [data-si="symbol"], [data-si="spelling"], [data-si-scheme="align"], [data-si-scheme="insert-structure"], [data-si="paste"], [data-si="cut"], [data-si="copy"], [data-si="select-all"], [data-si-paint], [data-si-paste-menu], [data-si-font], button[data-si-para], [data-si-pv]')) e.preventDefault(); });
    this.ribbon.addEventListener('dblclick', (e) => { if ((e.target as HTMLElement).closest('[data-si-paint]')) this.formatPainter(true); });
    // Table Design ▸ Borders: the pen, as Document mode's
    wirePen(this.penControls(), this.tableUI, () => this.activeTable?.refocus());
    // (Esc stops Border Painter wherever the typing is: the cells are drawn again after each edge painted)
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || keyForWindowOver(e, this.pane) || !this.tableUI.painting || !this.pane.isConnected || this.pane.offsetParent === null) return;
      e.preventDefault();
      e.stopPropagation();
      this.tableUI.setPainting(false);
      this.activeTable?.refocus();
    }, true);
    this.ribbon.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const tab = t.closest<HTMLElement>('[data-si-tab]');
      if (tab) { this.showRibbonTab(tab.dataset.siTab!); return; }
      if (t.closest('[data-si-paint]')) { this.formatPainter(false); return; }
      const pm = t.closest<HTMLElement>('[data-si-paste-menu]');
      if (pm) { this.pasteMenu(pm); return; }
      const para = t.closest<HTMLButtonElement>('button[data-si-para]');
      if (para) { void this.paragraph(para.dataset.siPara!); return; }
      const pvc = t.closest<HTMLButtonElement>('button[data-si-pv]');
      if (pvc) { void this.previewInsert(pvc.dataset.siPv!); return; }
      const fmt = t.closest<HTMLElement>('[data-si-fmt]');
      if (fmt) { if (!(fmt instanceof HTMLInputElement)) this.format(fmt.dataset.siFmt!); return; }
      const fl = t.closest<HTMLElement>('[data-si-font]');
      if (fl) { this.fontLauncher(fl); return; }
      const tbl = t.closest<HTMLElement>('[data-si-tbl]');
      if (tbl) { this.tableCommand(tbl.dataset.siTbl!, tbl); return; }
      const sp = t.closest<HTMLElement>('[data-si-spectrum]');
      if (sp) { void this.spectraPage?.command(sp.dataset.siSpectrum!); return; }
      const sc = t.closest<HTMLElement>('[data-si-scheme]');
      if (sc) { void this.schemePage?.command(sc.dataset.siScheme!, sc.dataset.arg ?? ''); return; }
      const xr = t.closest<HTMLElement>('[data-si-xray]');
      if (xr) { if (xr.dataset.siXray === 'under-compound') void this.xrayUnder(); else void this.xrayPage?.command(xr.dataset.siXray!); return; }
      const at = t.closest<HTMLElement>('[data-si-attach]');
      if (at) { if (this.project?.readOnly) { this.host.flash('This SI project is open read-only.'); return; } void (at.dataset.siAttach === 'choose' ? this.attachPage?.choose() : this.attachPage?.remove()); return; }
      const ms = t.closest<HTMLElement>('button[data-si-ms]');
      if (ms) { void this.msCommand(ms.dataset.siMs!); return; }
      const da = t.closest<HTMLElement>('button[data-si-dash]');
      if (da) { void this.dashCommand(da.dataset.siDash!); return; }
      const fig = t.closest<HTMLElement>('[data-si-fig]');
      if (fig) {
        const cmd = fig.dataset.siFig!, f = this.activeFigure;
        if (f && ['crop', 'rotate', 'reset-picture'].includes(cmd)) { this.pictureCommand(f.id, cmd, fig); return; }
        void f?.command(cmd);
        return;
      }
      const pl = t.closest<HTMLElement>('[data-si-place]');
      if (pl) { this.placeCommand(pl.dataset.siPlace!, pl); return; }
      const fp = t.closest<HTMLElement>('[data-si-figplace="position"]');
      if (fp && this.activeFigure) { const r = fp.getBoundingClientRect(); showContextMenu(r.left, r.bottom, this.positionItems(figureKey(this.activeFigure.id)), { run: () => {} }); return; }
      const b = t.closest<HTMLElement>('[data-si]');
      if (b) void this.run(b.dataset.si!);
    });
    this.ribbon.addEventListener('change', (e) => {
      const fi = (e.target as HTMLElement).closest<HTMLInputElement>('input[data-si-fmt]');
      if (fi) { this.format(fi.dataset.siFmt!, fi.value); return; }
      const ls = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-para]');
      if (ls) { const v = ls.value; ls.value = ''; void this.paragraph(ls.dataset.siPara!, v); return; }
      const wr = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-place-wrap]');
      if (wr) { if (this.placedStructure) void this.setWrap(this.placedStructure, wr.value as SiWrap | 'inline'); return; }
      const fw = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-figplace-wrap]');
      if (fw) { const f = this.activeFigure; if (f) void this.setWrap(figureKey(f.id), fw.value as SiWrap | 'inline').then(() => this.figurePlaceState()); return; }
      const pg = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-page]');
      if (pg) { void this.pageLook(pg.dataset.siPage!, pg.value); return; }
      const mf = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-ms]');
      if (mf) { void this.msCommand(mf.dataset.siMs!, mf.value); return; }
      const ds = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-dash]');
      if (ds) { void this.dashCommand(ds.dataset.siDash!, ds.value); return; }
      const f = (e.target as HTMLElement).closest<HTMLInputElement>('[data-si-field]');
      if (f?.dataset.siField === 'fig-width') { { const fig = this.activeFigure; if (fig) void fig.setWidth(cmRead(f.value, fig.state.width) ?? 0); }; return; }
      const t = this.activeTable;
      if (!f || !t) return;
      if (f.dataset.siField === 'shade') { void t.shade(f.value.toLowerCase() === '#ffffff' ? undefined : f.value.toLowerCase()); return; }
      if (f.dataset.siField === 'col-width') {
        const v = f.value.trim();
        const pt = v ? parseLength(v, lengthUnit()) : null;
        if (v && (pt === null || pt <= 0)) { this.host.flash('Type a width, such as 2.5 cm, 1 in or 30 mm; leave it empty for the column to fit its text.'); this.tableState(t); return; }
        void t.setColumnWidth(pt === null ? null : pt / PT_PER_CM);
        return;
      }
      if (f.dataset.siField === 'head') void t.setHeaderRows(Number(f.value));
      else void t.setPictureWidth(cmRead(f.value, t.state.width ?? 0) ?? 0);
    });
    // the Table Layout tab shows while a table's cell is being typed in; the last box typed in takes symbols and formatting
    this.pane.addEventListener('focusin', (e) => {
      const target = e.target as HTMLElement;
      const box = target.closest<HTMLElement>('.si-rich');
      if (box) this.typing = box;
      // (a plain field, on the page or in the preview's Find and comment boxes, takes the ribbon's Clipboard commands and symbols while it is the last place typed in)
      const plainWas = !!this.plain;
      this.plain = !box && (target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && ['text', 'search', 'number', 'email', 'url', 'tel'].includes(target.type))) && target !== this.preview?.input ? target : null;
      // (where the ribbon's Clipboard and Editing commands act: the SI page's boxes, or the Live Preview)
      const was = this.typedIn;
      if (this.preview && target === this.preview.input) this.typedIn = 'preview';
      else if (this.page.contains(target) || this.tree.contains(target)) this.typedIn = 'page';
      if (this.typedIn !== was || !!this.plain !== plainWas) this.fontState();
      const card = target.closest<HTMLElement>('.si-table-card');
      const t = card ? this.tables.find((x) => x.el === card) ?? null : null;
      if (t) this.tableChosen(t);
      else if (!target.closest('.si-table-card')) this.tableChosen(null);
      const fcard = target.closest<HTMLElement>('.si-figure-card');
      this.figureChosen(fcard ? this.figures.find((x) => x.el === fcard) ?? null : null);
    });
    document.addEventListener('selectionchange', () => {
      const sel = getSelection();
      if (sel?.rangeCount && this.typing?.contains(sel.anchorNode)) this.typingAt = sel.getRangeAt(0).cloneRange();
    });
    this.pane.addEventListener('keydown', (e) => this.key(e));
  }

  get project(): SiProject | null { return this.tab?.si ?? null; }

  /** Where the person last typed or clicked to type: a box on the SI page, or the Live Preview. */
  private typedIn: 'page' | 'preview' = 'page';
  /** The Live Preview when it was the last place typed in and is still shown (not while a plain box, such as Find, is typed in). */
  private get previewTyped(): SiPreview | null { return this.typedIn === 'preview' && !this.plainAt && this.liveOn && !this.pane.classList.contains('si-live-off') && this.preview ? this.preview : null; }

  /** The Live Preview, when it is on and shown on this page (it folds itself away on the Dashboard and the lists). */
  private async previewShown(): Promise<SiPreview | null> {
    const pv = this.liveOn && !this.pane.classList.contains('si-live-off') ? await this.livePreview() : null;
    // (not while it still has the project of the tab left)
    return pv && pv.holds(this.project) ? pv : null;
  }

  /** Why a command for the Live Preview can't be done now. */
  private noPreviewWhy(what: string): string {
    return this.liveOn ? `${what}, which this page doesn’t show: choose the project, a section or a compound first.` : `${what}: turn it on first (View ▸ Live Preview).`;
  }

  /** The table whose cell was last picked (the Table Layout tab acts on it). */
  private activeTable: SiTableEditor | null = null;
  /** The scheme page shown (the Scheme tab acts on it). */
  private schemePage: SiSchemePage | null = null;
  private spectraPage: SiSpectraPage | null = null;
  /** The X-ray structure page shown (the Crystal Structure tab acts on it). */
  private xrayPage: SiXrayPage | null = null;
  /** The figure last picked (the Picture Format tab acts on it). */
  private activeFigure: SiFigureEditor | null = null;
  /** The SI text box last typed in, and where in it. */
  private typing: HTMLElement | null = null;
  private typingAt: Range | null = null;

  private showRibbonTab(name: string): void {
    // (a tab hidden in Customize the Ribbon is not brought forward: the first tab showing is)
    const want = this.ribbon.querySelector<HTMLElement>(`[data-si-tab="${name}"]`);
    if (want?.classList.contains('rb-user-hidden')) {
      const first = [...this.ribbon.querySelectorAll<HTMLElement>('.rb-tablist [data-si-tab]')].find((b) => !b.hidden && !b.classList.contains('rb-user-hidden'));
      if (!first || first === want) return;
      name = first.dataset.siTab!;
    }
    for (const b of this.ribbon.querySelectorAll<HTMLElement>('[data-si-tab]')) b.setAttribute('aria-selected', String(b.dataset.siTab === name));
    for (const p of this.ribbon.querySelectorAll<HTMLElement>('[data-si-panel]')) p.hidden = p.dataset.siPanel !== name;
    if (name === 'layout') this.pageLookState();
  }

  /** Layout ▸ Hyphenation and Watermark show the project's settings. */
  private pageLookState(): void {
    const p = this.project;
    const v = p ? pageSettings(p.settings) : null;
    const hy = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-page="hyphen"]');
    if (hy) hy.value = v?.hyphenation ? 'auto' : 'none';
    const wm = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-page="watermark"]');
    if (wm) { const at = v?.watermark ? WATERMARKS.indexOf(v.watermark.text) : -1; wm.value = !v?.watermark ? '' : at >= 0 ? String(at) : 'other'; }
    for (const s of [hy, wm]) if (s) s.disabled = !p;
    const sec = this.currentSection();
    const or = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-page="orient"]');
    if (or) { or.value = sec && this.landscapeOf(sec) ? 'landscape' : 'portrait'; or.disabled = !sec || sec.type === 'spectra'; }
    const brk = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-page="break"]');
    const item = this.flowItem();
    if (brk) { brk.value = item && startsNewPage(item.data) ? 'nextPage' : 'continuous'; brk.disabled = !item; }
  }

  /** What Breaks sets: the compound picked, else the section picked (not the Spectra section, whose pages are its own). */
  private flowItem(): SiCompound | SiSection | null {
    const c = this.currentCompound();
    if (c) return c;
    // (a scheme page's own start isn't set here: not its section's either)
    if (this.pick.kind === 'scheme') return null;
    const s = this.currentSection();
    return s && s.type !== 'spectra' ? s : null;
  }

  /** Review ▸ Show Resolved: resolved flags and comments show as grayed cards too (remembered while Chemweave runs). */
  static showResolved = false;
  /** A comment just added in the Live Preview, whose card opens when the preview shows it. */
  private pendingFlag: string | null = null;
  /** The field flag button whose popover is open, and what closes it (a second click closes it). */
  private flagPop: { at: HTMLElement; close: () => void } | null = null;

  /** The cards of a field's flags and comments, under its flag button: reply, resolve or delete there. */
  private flagPopover(at: HTMLElement, anchors: string[], on: { compound: string; field: string }): void {
    const p = this.project;
    if (!p) return;
    const was = this.flagPop;
    was?.close();
    if (was?.at === at) return;
    const pop = el('div', 'si-flag-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Flags and comments');
    const people = p.people;
    const close = (): void => { pop.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc, true); if (this.flagPop?.close === close) this.flagPop = null; };
    const outside = (e: MouseEvent): void => { if (!pop.contains(e.target as Node) && !at.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !keyForWindowOver(e, pop) && !(e.target as HTMLElement).closest?.('.cmt-input')) { close(); at.focus(); } };
    for (const fl of p.allFlags().filter((x) => anchors.includes(x.anchor))) {
      const iso = (d: string): string => (d && !Number.isNaN(Date.parse(d)) ? new Date(d).toISOString() : '');
      const thread: CommentThread = { author: fl.flag.by || 'SI flag', date: iso(fl.flag.at), text: fl.flag.comment, ...(fl.thread.replies.length ? { replies: fl.thread.replies.map((r) => ({ author: r.by || 'SI flag', date: iso(r.at), text: r.text })) } : {}), ...(fl.resolved ? { done: true } : {}) };
      const run = (change: FlagChange): void => { close(); void this.flagChange(fl.anchor, change).catch((e: unknown) => this.host.flash(e instanceof Error ? e.message : String(e), 8000)); };
      pop.append(threadCard(thread, {
        active: true, editing: false, label: fl.isFlag ? 'Flag' : 'Comment', cls: fl.isFlag ? 'si-flag-card' : '', people,
        actions: {
          edit: (text, reply) => run({ what: 'edit', reply: reply ?? null, text }),
          reply: (text) => run({ what: 'reply', text }),
          removeReply: (i) => run({ what: 'remove-reply', reply: i }),
          resolve: (done) => run({ what: 'resolve', done }),
          remove: () => run({ what: 'delete' }),
          focus: () => { if (this.preview && this.liveOn) this.preview.showFlag(fl.anchor); },
        },
      }));
    }
    // (another flag or comment on the same field)
    const more = el('button', 'si-flag-more', 'New Comment…');
    more.type = 'button';
    more.title = 'Another flag or comment on this field';
    more.addEventListener('click', () => {
      close();
      void (async () => {
        const asking = ask('New Comment', [
          { name: 'text', label: 'Comment', value: '', type: 'textarea' },
          { name: 'flag', label: 'Flag for checking', value: 'true', type: 'checkbox', help: 'A flag shows on the SI page’s field and is counted until it is resolved; a comment is a note only.' },
        ], { ok: 'Add Comment' });
        const box = [...document.querySelectorAll<HTMLTextAreaElement>('dialog.ask textarea')].pop();
        if (box) mentionPicker(box, people);
        const got = await asking;
        if (!got || !got.text.trim() || this.project !== p) return;
        if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
        await this.act(() => p.addFlagNote(on, got.text.trim(), got.flag === 'true'), true, undefined, undefined, 'New Comment');
        this.liveSoon(0);
      })().catch((e: unknown) => this.host.flash(e instanceof Error ? e.message : String(e), 8000));
    });
    pop.append(more);
    popupHost(at).append(pop);
    const r = at.getBoundingClientRect();
    pop.style.top = `${Math.min(window.innerHeight - pop.offsetHeight - 8, r.bottom + 4)}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.right - pop.offsetWidth))}px`;
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', esc, true);
    this.flagPop = { at, close };
    // (into the window, for the keyboard)
    pop.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  /** Review ▸ Show Comments and Show Resolved show whether they're on. */
  private commentState(): void {
    const on = (cmd: string, v: boolean): void => { for (const b of this.ribbon.querySelectorAll(`[data-si="${cmd}"]`)) b.setAttribute('aria-pressed', String(v)); };
    on('show-comments', this.preview?.comments.shown ?? true);
    on('show-resolved', SiMode.showResolved);
  }

  /**
   * Review ▸ New Comment: on the text at the Live Preview's caret. Its field's text takes it (a
   * flag there shows on the SI page's field too); any other text, the nearest heading above it.
   * Flag for Checking (on unless unticked) makes it a flag, counted with the warnings.
   */
  private async newComment(): Promise<void> {
    const p = this.project;
    const pv = this.preview;
    if (!p) return;
    if (!pv || !this.liveOn) { this.host.flash('Turn on View ▸ Live Preview and click in the text where you want to attach the comment.'); return; }
    if (!(await pv.ready()) || this.project !== p) return;
    if (!pv.holds(p)) { this.host.flash('The Live Preview is not up to date yet: wait a moment, then try again.'); return; }
    let on = pv.commentTarget();
    // (text of a compound's that has no field row on the SI page, such as its own typed text: on its name)
    if (on && 'compound' in on && on.field !== 'name') {
      const field = on.field;
      try { if (!fieldsOf(p.compound(on.compound)).some((e) => fieldDef(e)?.key === field)) on = { compound: on.compound, field: 'name' }; } catch { /* (gone: refused below) */ }
    }
    if (!on) { this.host.flash('Click in a section’s or a compound’s text first: the cover page and the text block take no comments.'); return; }
    const where = 'compound' in on ? `${(() => { try { return compoundName(p.compound(on.compound)) || displayId(p.idReport(), on.compound); } catch { return 'the compound'; } })()} ▸ ${fieldNameOn(p.compounds.find((c) => c.id === on.compound) ?? null, on.field)}` : (() => { try { return p.section(on.section).name; } catch { return 'the section'; } })();
    const asking = ask('New Comment', [
      { name: 'text', label: 'Comment', value: '', placeholder: 'e.g. @Reviewer, is this yield isolated?', type: 'textarea' },
      { name: 'flag', label: 'Flag for checking', value: 'true', type: 'checkbox', help: 'A flag shows on the SI page’s field and is counted until it is resolved; a comment is a note only.' },
    ], { ok: 'Add Comment', note: `On ${where}.` });
    // (@ and a name's start offers the people to mention, as in a card's reply box)
    const box = [...document.querySelectorAll<HTMLTextAreaElement>('dialog.ask textarea')].pop();
    if (box) mentionPicker(box, p.people);
    const got = await asking;
    if (!got || !got.text.trim() || this.project !== p) return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    let anchor = '';
    await this.act(async () => { anchor = await p.addFlagNote(on, got.text.trim(), got.flag === 'true'); }, true, undefined, undefined, 'New Comment');
    if (!anchor) return;
    this.liveSoon(0);
    // (its card shown once the preview has it)
    this.pendingFlag = anchor;
  }

  /** A change from a flag's card (Live Preview): one step of Undo, named for it; the preview and the SI page show it. */
  private async flagChange(anchor: string, c: FlagChange): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    const label = c.what === 'reply' ? 'Reply to Flag' : c.what === 'edit' ? 'Edit Flag' : c.what === 'remove-reply' ? 'Delete Reply' : c.what === 'resolve' ? (c.done ? 'Resolve Flag' : 'Reopen Flag') : 'Delete Flag';
    await this.act(async () => {
      if (c.what === 'reply') await p.replyToFlag(anchor, c.text);
      else if (c.what === 'edit') await p.editFlagNote(anchor, c.reply, c.text);
      else if (c.what === 'remove-reply') await p.removeFlagReply(anchor, c.reply);
      else if (c.what === 'resolve') await p.resolveFlag(anchor, c.done);
      else await p.deleteFlag(anchor);
    }, true, undefined, undefined, label);
    this.liveDirty = true;
    this.liveSoon(0);
  }

  /** Picture Format ▸ Crop, Rotate (its menu) or Reset Picture on a figure (by its id). */
  private pictureCommand(id: string, cmd: string, from: HTMLElement | null): void {
    const fail = (e: unknown): void => this.host.flash(e instanceof Error ? e.message : String(e), 8000);
    if (cmd === 'rotate') {
      const r = (from ?? this.ribbon).getBoundingClientRect();
      const run = (how: Turn) => () => void this.editPicture(id, how).catch(fail);
      showContextMenu(r.left, r.bottom, [
        { label: 'Rotate Right 90°', run: run('right') },
        { label: 'Rotate Left 90°', run: run('left') },
        { label: 'Flip Vertical', run: run('flipV') },
        { label: 'Flip Horizontal', run: run('flipH') },
      ], { run: () => {} });
      return;
    }
    void this.editPicture(id, cmd === 'crop' ? 'crop' : 'reset').catch(fail);
  }

  /**
   * Crop or rotate a figure's picture, or put the original back: the figure's entry keeps how its
   * picture is cropped and turned (si/picture-edit.ts), and the SI page and the compiled SI draw
   * it so; the picture file is never changed and no copy is written. A figure of an older project
   * that shows an edited copy goes back to its original, the copy taken away. One step of Undo,
   * named for the command.
   */
  private async editPicture(id: string, how: Turn | 'crop' | 'reset'): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    // (what is being typed, a figure's label too, is written first: the figure's entry is read after it)
    await this.commitAll();
    const pathOf = (folder: string, rel: string): string => [folder, rel].filter(Boolean).join('/');
    const stateOf = (entry: Json): { file: string; was: PictureEdit | null; original: string } => {
      const file = typeof entry.file === 'string' ? entry.file : '';
      const was = pictureEditOf(entry);
      return { file, was, original: was?.original ?? file };
    };
    const kindName = (rel: string): string => rel.slice(rel.lastIndexOf('.') + 1).toUpperCase();
    let crop: Crop | null = null;
    if (how === 'crop') {
      // (the window shows the picture rotated as it is, uncropped, at a size the window needs)
      const found = await p.figureOwnerOf(id);
      if (!found) { this.host.flash('This figure is no longer in the project.'); return; }
      const st = stateOf(found.entry);
      if (!st.original) { this.host.flash('This figure has no picture yet.'); return; }
      if (!editableKind(st.original)) { this.host.flash(`A ${kindName(st.original)} picture can’t be cropped here: crop it before adding it, or paste it as a picture.`); return; }
      const bytes = await p.folder.readBytes(pathOf(found.folder, st.original));
      if (!bytes) { this.host.flash(`${st.original.slice(st.original.lastIndexOf('/') + 1)} is no longer in the project.`); return; }
      const now = st.was ?? { original: st.original, rotate: 0 as const, flip: false, crop: { ...NO_CROP } };
      const whole = await renderEdited(st.original, bytes, { ...now, crop: { ...NO_CROP } }, 1600);
      if (!whole) { this.host.flash('This picture could not be read.'); return; }
      const url = URL.createObjectURL(new Blob([whole.bytes as BlobPart], { type: whole.mime }));
      try {
        // (its size read from the file itself: an SVG without a set size has no natural width in an image)
        const dims = await sourceSize(whole.svg ? 'preview.svg' : 'preview.png', whole.bytes);
        if (!dims) { this.host.flash('This picture could not be read.'); return; }
        // (as it prints: a picture's resolution across and down can differ, and Crop to Proportions is of the printed picture)
        const print = await printedSize(st.original, bytes), side = now.rotate % 2 ? print && print.w / print.h : print && print.h / print.w;
        crop = await askCrop(url, dims.w, side ? dims.w * side : dims.h, now.crop);
      } finally { URL.revokeObjectURL(url); }
      if (!crop) return;
    }
    if (this.project !== p || p.readOnly) return;
    const LABELS: Record<string, string> = { crop: 'Crop', reset: 'Reset Picture', right: 'Rotate Right 90°', left: 'Rotate Left 90°', flipV: 'Flip Vertical', flipH: 'Flip Horizontal' };
    // (the figure shown on the SI page is painted again by itself: the page and its selection stay)
    const shown = this.activeFigure?.id === id ? this.activeFigure : null;
    let say = '';
    // (read again in the queue: the change is made to the figure as it is then, one after another)
    await this.act(async () => {
      const found = await p.figureOwnerOf(id);
      if (!found) { say = 'This figure is no longer in the project.'; return; }
      const { file, was, original } = stateOf(found.entry);
      if (!original) { say = 'This figure has no picture yet.'; return; }
      const entry: Json = { ...found.entry };
      // (an older project's edited copy, shown in place of the original: taken away once the original shows)
      const copy = was?.copy && file === was.copy ? was.copy : undefined;
      const plain: PictureEdit = { original, rotate: 0, flip: false, crop: { ...NO_CROP } };
      // (a width set by hand is for the picture as it was: the same scale is kept, so a crop makes it narrower, not bigger)
      const keepScale = async (folder: string, rel: string, from: PictureEdit, to: PictureEdit, data?: Uint8Array | null): Promise<void> => {
        const key = Number(entry.width) > 0 ? 'width' : Number(entry.width_cm) > 0 ? 'width_cm' : '';
        if (!key) return;
        const src = data ?? await p.folder.readBytes(pathOf(folder, rel));
        const size = src ? await printedSize(rel, src) : null;
        if (!size) return;
        const a = shownWidth(size.w, size.h, from), b = shownWidth(size.w, size.h, to);
        if (a > 0 && b > 0 && Math.abs(a - b) > 1e-9) entry[key] = Math.max(0.01, Math.round(Number(entry[key]) * (b / a) * 100) / 100);
      };
      if (how === 'reset') {
        if (!was || (!copy && isPlain(was))) { say = 'This picture is the original already.'; return; }
        if (copy && !(await p.folder.exists(pathOf(found.folder, original)))) { say = `The original, ${original.slice(original.lastIndexOf('/') + 1)}, is no longer in the project, so the edited picture stays.`; return; }
        await keepScale(found.folder, original, was, plain);
        entry.file = original;
        delete entry[EDIT_KEY];
      } else {
        if (!editableKind(original)) { say = `A ${kindName(original)} picture can’t be ${how === 'crop' ? 'cropped' : 'rotated'} here: ${how === 'crop' ? 'crop' : 'rotate'} it before adding it, or paste it as a picture.`; return; }
        const bytes = await p.folder.readBytes(pathOf(found.folder, original));
        if (!bytes) { say = `${original.slice(original.lastIndexOf('/') + 1)} is no longer in the project.`; return; }
        const now = was ? { original, rotate: was.rotate, flip: was.flip, crop: was.crop } : plain;
        const next: PictureEdit = how === 'crop' ? { ...now, crop: crop! } : turned(now, how);
        // (a picture that can't be drawn cropped is left as it was)
        if (!isPlain(next) && !(await renderEdited(original, bytes, next, 64))) { say = 'This picture could not be read, so it was left unchanged.'; return; }
        await keepScale(found.folder, original, now, next, bytes);
        entry.file = original;
        if (isPlain(next)) delete entry[EDIT_KEY];
        else entry[EDIT_KEY] = editRecord(next);
      }
      await p.setFigureEntry(found.owner, id, (current) => {
        if (current && Object.hasOwn(current, CAPTION_KEY)) entry[CAPTION_KEY] = current[CAPTION_KEY];
        else delete entry[CAPTION_KEY];
        return entry;
      });
      // (an older project's copy, shown or kept from a Reset Picture for the next edit, is not needed now;
      // moved to the Trash only once the figure no longer points at it)
      if (was?.copy) await p.removeEditedCopy(found.owner, id, was.copy, original);
    }, !shown, undefined, undefined, LABELS[how]);
    if (say) { this.host.flash(say, 6000); return; }
    shown?.refresh();
    if (shown && this.activeFigure === shown) this.figureChosen(shown);
    this.liveSoon(0);
  }

  /** A section's pages are on their side: its own orientation or its section's. */
  private landscapeOf(s: SiSection): boolean {
    const p = this.project;
    return sectionLandscape(s, (x) => { try { return x.parentId && p ? p.section(x.parentId) : null; } catch { return null; } });
  }

  /** Layout ▸ Orientation (the section picked) or Breaks (the compound or section picked), in one step of Undo. */
  private async sectionPageLook(what: 'orient' | 'break', v: string): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (what === 'orient') {
      const sec = this.currentSection();
      const on = v === 'landscape';
      if (!sec || sec.type === 'spectra') { this.host.flash(sec ? 'The Spectra section sets its own pages (each spectrum’s Orientation).' : 'Select a section first.'); this.pageLookState(); return; }
      if (on === this.landscapeOf(sec)) { this.pageLookState(); return; }
      // (the same as its section's: it just follows it again; else its own)
      const parent = ((): SiSection | null => { try { return sec.parentId ? p.section(sec.parentId) : null; } catch { return null; } })();
      const follows = on === (parent ? this.landscapeOf(parent) : false);
      await this.act(() => this.savedOr(sec.data, () => {
        if (follows) delete sec.data.orientation; else sec.data.orientation = on ? 'landscape' : 'portrait';
      }, () => p.saveSection(sec)), false, undefined, undefined, on ? 'Landscape' : 'Portrait');
      // (an open scheme page draws its scheme again at the new text width)
      void this.schemePage?.drawPreview().catch(() => {});
    } else {
      const item = this.flowItem();
      const on = v === 'nextPage';
      if (!item) { this.host.flash('Select a compound or section first.'); this.pageLookState(); return; }
      if (on === startsNewPage(item.data)) { this.pageLookState(); return; }
      await this.act(() => this.savedOr(item.data, () => { setNewPage(item.data, on); }, () => ('kind' in item ? p.saveCompound(item) : p.saveSection(item))), false, undefined, undefined, on ? 'Section Break' : 'Remove Section Break');
    }
    this.pageLookState();
  }

  /** Layout ▸ Hyphenation or Watermark: the project's page settings, in one step of Undo; the Live Preview shows it. */
  private async pageLook(what: string, v: string): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); this.pageLookState(); return; }
    const was = pageSettings(p.settings);
    let label = '';
    let change: (() => void) | null = null;
    if (what === 'hyphen') {
      const on = v === 'auto';
      if (on !== was.hyphenation) { label = 'Hyphenation'; change = () => storeHyphenation(p.settings, on); }
    } else if (what === 'watermark') {
      let w: Watermark | null | undefined;
      if (v === 'remove') w = null;
      else if (v === 'custom') {
        const at = was.watermark ?? defaultWatermark();
        this.pageLookState();
        const got = await ask('Watermark', [
          { name: 'text', label: 'Text', value: at.text, suggestions: WATERMARKS },
          { name: 'font', label: 'Font', value: at.font, suggestions: ['Calibri', 'Arial', 'Times New Roman', 'Inter', 'IBM Plex Sans'] },
          { name: 'color', label: 'Color', value: at.color, type: 'color' },
          { name: 'layout', label: 'Layout', value: at.layout, options: [{ value: 'diagonal', label: 'Diagonal' }, { value: 'horizontal', label: 'Horizontal' }] },
          { name: 'faded', label: 'Semitransparent', value: String(at.faded), type: 'checkbox' },
        ], { ok: 'Apply', note: 'Ghosted text behind every page of the compiled SI, saved as a Word watermark.' });
        if (!got || this.project !== p) return;
        // (it may have turned read-only while the box was open)
        if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
        const text = got.text.trim();
        w = text ? { text, font: got.font.trim() || 'Calibri', color: got.color || '#c0c0c0', layout: got.layout === 'horizontal' ? 'horizontal' : 'diagonal', faded: got.faded === 'true' } : null;
      } else if (v !== '' && WATERMARKS[Number(v)] !== undefined) w = { ...(was.watermark ?? defaultWatermark()), text: WATERMARKS[Number(v)] };
      // (a choice that changes nothing writes nothing)
      if (w !== undefined && JSON.stringify(w) !== JSON.stringify(was.watermark)) {
        const to = w;
        label = to ? 'Watermark' : 'Remove Watermark';
        change = () => storeWatermark(p.settings, to);
      }
    }
    if (what === 'orient' || what === 'break') { await this.sectionPageLook(what, v); return; }
    if (!change) { this.pageLookState(); return; }
    const f = change;
    // (a save that fails puts the settings back, so the Live Preview doesn't show what wasn't saved)
    await this.act(() => this.savedOr(p.settings, f, () => p.saveSettings()), false, undefined, undefined, label);
    this.pageLookState();
  }

  /** A table's cell picked (or none): the Table Layout tab shows (or goes), with that table's state. */
  private tableChosen(t: SiTableEditor | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="table"]')!;
    const design = this.ribbon.querySelector<HTMLElement>('[data-si-tab="tabledesign"]')!;
    if (t === this.activeTable && !tab.hidden === !!t) { if (t) this.tableState(t); return; }
    if (t !== this.activeTable) this.leaveField((x) => x !== 'fig-width');
    this.activeTable = t;
    tab.hidden = !t;
    design.hidden = !t;
    if (!t && this.tableUI.painting) this.tableUI.setPainting(false);
    if (!t && (tab.getAttribute('aria-selected') === 'true' || design.getAttribute('aria-selected') === 'true')) this.showRibbonTab('home');
    if (t) this.tableState(t);
  }

  /**
   * Table Design and Table Layout on the table picked: the Borders menu, the pen, Border Painter
   * and Cell Margins are Document mode's (DocTablesUI), working on the SI table as a document's
   * table (si/table-format.ts); the rest is the table editor's own.
   */
  private readonly tableUI = new DocTablesUI({
    file: () => null,
    target: () => {
      const t = this.activeTable, td = t?.tableData();
      return t && td ? { id: 0, ...t.at, t: td } : null;
    },
    block: () => this.activeTable?.block() ?? null,
    setTable: (_id, td, kind) => { void this.activeTable?.setData(() => td, kind.replace(/\b[a-z]/g, (x) => x.toUpperCase())); },
    textW: () => this.activeTable?.textWidth() ?? this.tableTextWidth(null),
    flash: (m, ms) => this.host.flash(m, ms),
    focus: () => this.activeTable?.refocus(),
    leaveCell: () => {},
    startCell: () => {},
    changed: () => {
      // (Border Painter on: the crosshair over every table's cells)
      for (const x of this.tables) x.showPainting(this.tableUI.painting);
      if (this.activeTable) this.tableState(this.activeTable);
    },
    inCell: () => !!this.activeTable?.oneCell,
  });

  /** View Gridlines (Table Layout): faint lines in the Live Preview on table edges with no border; off at first, as in Document mode. */
  private gridlines = false;

  /** The width of the text a section's tables are set in (Project Settings ▸ Page), in points: across the page turned on its side when the section is landscape, as the compiled SI has it. */
  private tableTextWidth(s: SiSection | null): number {
    const p = this.project;
    const page = pageOf(p?.settings ?? {}, { w: 612, h: 792, top: 72, bottom: 72, left: 72, right: 72, header: 36, footer: 36 });
    return textWidthOf(page, !!s && this.landscapeOf(s));
  }

  private tableCommand(cmd: string, b: HTMLElement): void {
    const t = this.activeTable;
    if (!t) return;
    if (this.project?.readOnly && cmd !== 'gridlines' && cmd !== 'select-table') { this.host.flash('This SI project is open read-only.'); return; }
    const r = b.getBoundingClientRect();
    switch (cmd) {
      case 'borders': this.tableUI.bordersMenu(r.left, r.bottom + 2, 'ACS Rules Only'); return;
      case 'painter': this.tableUI.setPainting(!this.tableUI.painting); return;
      // (in cm, as the Width box)
      case 'cell-margins': void this.tableUI.cellMarginsDialog(); return;
      case 'gridlines':
        this.gridlines = !this.gridlines;
        if (this.preview) { this.preview.view.gridlines = this.gridlines; this.preview.view.redraw(); }
        this.tableState(t);
        return;
    }
    void t.command(cmd);
  }

  /** An X-ray structure's page shown (or none): the Crystal Structure tab shows (or goes). */
  /** A scheme page shown (or none): the Scheme tab shows (or goes), its commands greyed out when they don't apply to what is picked. */
  private schemeShown(x: SiSchemePage | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="scheme"]')!;
    this.schemePage = x;
    tab.hidden = !x;
    if (!x) { if (tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home'); return; }
    const st = x.state;
    const off: Record<string, boolean> = {
      draw: !st.box, paste: !st.box, 'move-left': !st.canLeft, 'move-right': !st.canRight, remove: !st.box,
      'remove-step': !st.step, 'step-left': !st.stepLeft, 'step-right': !st.stepRight, 'mark-compound': !st.box || st.linked,
      'show-compound': !st.box || st.linked, 'open-compound': !st.linked, unlink: !st.linked,
    };
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-scheme]')) {
      b.disabled = !!off[b.dataset.siScheme!];
      if (b.dataset.siScheme === 'align') b.setAttribute('aria-pressed', String(b.dataset.arg === st.align && !!x.picked && x.picked.kind === 'step'));
    }
  }

  /** A compound's spectra page shown (or none): the Spectrum tab shows (or goes), its commands greyed out when they don't apply. */
  private spectraShown(x: SiSpectraPage | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="spectrum"]')!;
    this.spectraPage = x;
    tab.hidden = !x;
    if (!x) { if (tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home'); return; }
    const st = x.state;
    const ro = !!this.project?.readOnly;
    const off: Record<string, boolean> = { up: !st.up || ro, down: !st.down || ro, auto: !st.manual || ro, 'scope-page': !st.several, 'scope-file': !st.several, reset: !st.own || ro, 'reset-place': !st.moved || ro };
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-spectrum]')) {
      const c = b.dataset.siSpectrum!;
      b.disabled = !!off[c];
      if (c === 'scope-page' || c === 'scope-file') b.setAttribute('aria-pressed', String((c === 'scope-file') === (st.scope === 'file')));
    }
  }

  private spectraCompoundPage(out: HTMLElement, c: SiCompound, sectionId: string): void {
    const p = this.project!;
    let section: SiSection | null = null;
    try { section = p.section(sectionId); } catch { /* gone: the defaults */ }
    const page = new SiSpectraPage({
      project: p, compound: c, section,
      flash: (m, ms) => this.host.flash(m, ms),
      idOf: (x) => this.idOf(x),
      contentsOf: (m) => this.host.contentsOf(m),
      sizeOf: (x) => this.host.sizeOf(x),
      pictureOf: (m) => this.host.pictureOf(m),
      pdfPages: (b, most, each) => import('../render/pdf-page').then((m) => m.pdfPages(b, most, each)),
      contentBox: (src) => import('../render/pdf-page').then((m) => m.pictureContentBox(src)),
      inkMap: (src) => import('../render/pdf-page').then((m) => m.pictureInkMap(src)),
      act: (f) => this.act(f, false),
      saveTyped: this.kept(p).typed.save,
      chosen: (x) => { if (x === this.spectraPage) this.spectraShown(x); },
      openSection: () => this.go({ kind: 'section', id: sectionId }),
      openData: () => this.go({ kind: 'compound', id: c.id }),
    });
    out.append(page.el);
    this.spectraShown(page);
  }

  private schemeCard(out: HTMLElement, k: SiScheme): void {
    const p = this.project!;
    const page = new SiSchemePage({
      project: p,
      scheme: k,
      flash: (m, ms) => this.host.flash(m, ms),
      label: this.label,
      mentionable: this.mentionable,
      contentsOf: (m) => this.host.contentsOf(m),
      molfileOf: (c) => this.host.molfileOf(c),
      pictureOf: (m) => this.host.pictureOf(m),
      // (display only, so the quick drawing: drawingFiles is a Promise when a cropped picture is in it)
      drawingSvg: (c) => { if (this.host.drawingSvgNow) return this.host.drawingSvgNow(c); const f = this.host.drawingFiles(c); return f && !(f instanceof Promise) ? f.svg : null; },
      editStructure: (c, t, done, place) => this.draw(c, t, done, undefined, place),
      readClipboard: () => this.host.readClipboard(),
      idOf: (c) => this.idOf(c),
      chosen: (x) => { if (x === this.schemePage) this.schemeShown(x); },
      // (a scheme page's action as one named step of Undo, after the saves on their way)
      step: (label, f) => this.change(p, label, f),
      saveTyped: this.kept(p).typed.save,
      whose: (e, mine) => this.whose(p, e, mine, () => {}, false),
      redraw: () => { for (const c of k.children) this.forgetStructure(c); this.shownKey = ''; this.refresh(); },
      renamed: () => { if (this.project === p) this.renderTree(); },
      openCompound: (id) => this.go({ kind: 'compound', id }),
    });
    out.append(page.el);
    this.schemeShown(page);
  }

  /** The Manuscript Check page shown (its ribbon tab acts on it), and what it keeps per project. */
  private msPage: SiManuscriptPage | null = null;
  private lastPageKind = '';
  private msStates = new WeakMap<SiProject, ManuscriptState>();
  private msState(p: SiProject): ManuscriptState {
    let st = this.msStates.get(p);
    if (!st) { st = newManuscriptState(); this.msStates.set(p, st); }
    return st;
  }
  private msShown(x: SiManuscriptPage | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="ms"]')!;
    this.msPage = x;
    tab.hidden = !x;
    if (!x && tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
    if (!x || !this.project) return;
    const st = this.msState(this.project);
    this.ribbon.querySelector<HTMLSelectElement>('select[data-si-ms="ms-filter"]')!.value = st.filter;
    for (const b of this.ribbon.querySelectorAll('[data-si-ms="ms-dismissed"]')) b.setAttribute('aria-pressed', String(st.showDismissed));
  }
  private async msCommand(cmd: string, value = ''): Promise<void> {
    if (!this.msPage) return;
    await this.msPage.command(cmd, value);
    if (cmd === 'ms-dismissed' && this.project) for (const b of this.ribbon.querySelectorAll('[data-si-ms="ms-dismissed"]')) b.setAttribute('aria-pressed', String(this.msState(this.project).showDismissed));
  }
  /** The last manuscript check's result, worked out once from what was read last time (for the tree's count and the Warnings page). */
  private msWarming = new WeakSet<SiProject>();
  private msWarm(p: SiProject): void {
    const st = this.msState(p);
    if (st.result || this.msWarming.has(p)) return;
    this.msWarming.add(p);
    void cachedResult(p, { facts: (m) => this.host.siFacts(m) }).then((r) => {
      if (!r || st.result) return;
      st.result = r;
      if (this.project === p) this.renderTree();
    });
  }

  private attachPage: SiAttachmentPage | null = null;
  private attachShown(x: SiAttachmentPage | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="attach"]')!;
    this.attachPage?.dispose();
    this.attachPage = x;
    tab.hidden = !x;
    if (!x && tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
  }

  /** The Cover Page tab: shown while the cover page is being edited (its accent draws the eye; it is not brought forward). */
  private coverShown(on: boolean): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="cover"]')!;
    tab.hidden = !on;
    if (!on && tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
  }

  private xrayShown(x: SiXrayPage | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="xray"]')!;
    this.xrayPage = x;
    tab.hidden = !x;
    if (!x && tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
    const s = x && this.currentSection();
    this.ribbon.querySelector('[data-si-xray="under-compound"]')!.setAttribute('aria-pressed', String(!!s && this.isUnderCompound(s)));
  }

  /** Whether an X-ray structure is printed under its compound, not as a section of its own. */
  private isUnderCompound(s: SiSection): boolean { return !!this.project && [...this.project.anchored.values()].some((l) => l.includes(s)); }

  /** Crystal Structure ▸ Under the Compound: the structure printed under the compound it shows, or as a section again. */
  private async xrayUnder(): Promise<void> {
    const p = this.project, s = this.currentSection();
    if (!p || s?.type !== 'xray') return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    await this.commitAll();
    const under = !this.isUnderCompound(s);
    if (under && !p.compounds.some((c) => c.id === s.data.compound)) { this.host.flash('Choose the compound the structure shows first (Shows, on its page).', 5000); return; }
    await this.act(() => p.setXrayUnderCompound(s.id, under), true, undefined, undefined, 'Under the Compound');
  }

  // ---------------------------------------------------------------- a structure's place (placement.ts)

  /** The structure or figure picked in the Live Preview, by its placement key (its Picture Format tab acts on it). */
  private placedStructure: string | null = null;

  /** A structure or figure picked in the Live Preview (or none): its Picture Format tab shows (or goes), with its Wrap Text. */
  private structureChosen(key: string | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="place"]')!;
    this.placedStructure = key;
    tab.hidden = !key;
    if (!key) { if (tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home'); return; }
    // (the SI page's own figure tab goes: one Picture Format at a time)
    this.figureChosen(null);
    this.placeState();
    this.showRibbonTab('place');
  }

  /** The Picture Format tab showing the picked structure's or figure's Wrap Text, and the commands for its kind. */
  private placeState(): void {
    const p = this.project, key = this.placedStructure;
    if (!p || !key) return;
    const kind = kindOfKey(key);
    const pl = placementOf(p.settings, key);
    const sel = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-place-wrap]')!;
    // (a figure's caption floats with it in a frame: no Behind Text or In Front of Text)
    for (const o of sel.options) o.hidden = o.value !== 'inline' && kind === 'figures' && !FIGURE_WRAPS.includes(o.value as SiWrap);
    // (the gallery shows it checked when it opens)
    sel.value = pl.position === 'inline' ? 'inline' : pl.wrap;
    for (const g of this.ribbon.querySelectorAll<HTMLElement>('[data-si-place-for]')) g.style.display = g.dataset.siPlaceFor === kind ? '' : 'none';
    this.ribbon.querySelector<HTMLElement>('[data-si-place-all]')!.textContent = kind === 'figures' ? 'Apply to All Figures' : 'Apply to All Structures';
  }

  private placeCommand(cmd: string, from: HTMLElement | null): void {
    const key = this.placedStructure, p = this.project;
    if (!key || !p) return;
    if (cmd === 'edit') { const c = p.compounds.find((x) => structureKey(x.id) === key); if (c) this.editStructure(c); return; }
    if (cmd === 'position' && from) { const r = from.getBoundingClientRect(); showContextMenu(r.left, r.bottom, this.positionItems(key), { run: () => {} }); return; }
    if (['crop', 'rotate', 'reset-picture'].includes(cmd) && key.startsWith('f:')) { this.pictureCommand(key.slice(2), cmd, from); return; }
    if (cmd === 'reset') { void this.placeChange(() => storeOwnPlacement(p.settings, key, null)); return; }
    if (cmd === 'apply-all') {
      const pl = placementOf(p.settings, key), kind = kindOfKey(key);
      void this.placeChange(() => { storeProjectPlacement(p.settings, pl, kind); clearOwnPlacements(p.settings, kind); });
    }
  }

  /** Change where structures and figures go (the project's settings): one step of Undo, then the Live Preview and the tab show it. */
  private placeChange(f: () => void): Promise<void> {
    const p = this.project;
    if (!p) return Promise.resolve();
    // (read-only: nothing changes, and the tab shows it so again)
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); this.placeState(); this.figurePlaceState(); return Promise.resolve(); }
    return this.act(async () => {
      // (a save that fails leaves the settings as they were: the preview shows what is saved, and the next save doesn't write this)
      const was = cloneJson(p.settings);
      try { f(); await p.saveSettings(); } catch (e) { if (!(e instanceof ChangedOutsideError)) putBack(p.settings, was); throw e; }
    }, false).then(() => { this.placeState(); this.figurePlaceState(); });
  }

  /** A structure's or figure's own Position or Wrap Text (a choice the same as the project's is not kept as its own). */
  private setOwn(key: string, change: OwnPlacement): Promise<void> {
    const p = this.project;
    if (!p) return Promise.resolve();
    // (what it shows now stays, apart from the change: the project's choice taken as its own)
    const now = placementOf(p.settings, key);
    return this.placeChange(() => storeOwnPlacement(p.settings, key, { position: now.position, wrap: now.wrap, top: now.top, ...change }));
  }

  /** Wrap Text: In Line with Text puts it in the line; another takes it out of the line (at the project's place, or the left). */
  private setWrap(key: string, v: SiWrap | 'inline'): Promise<void> {
    const p = this.project;
    if (!p) return Promise.resolve();
    if (v === 'inline') return this.setOwn(key, { position: 'inline' });
    const now = placementOf(p.settings, key);
    const base = projectPlacement(p.settings, kindOfKey(key)).position;
    return this.setOwn(key, { wrap: v, ...(now.position === 'inline' ? { position: base === 'inline' ? 'left' : base } : {}) });
  }

  private positionItems(key: string): MenuItem[] {
    const p = this.project!;
    const pl = placementOf(p.settings, key);
    const inline = pl.position === 'inline';
    const items = POSITIONS.map((v): MenuItem => ({ label: POSITION_NAMES[v], checked: pl.position === v, ...(v === 'center' && kindOfKey(key) === 'figures' ? { title: 'When centered, text flows above and below the figure' } : {}), run: () => void this.setOwn(key, { position: v }) }));
    if (kindOfKey(key) === 'figures') return items;
    return [
      ...items,
      null,
      { label: 'Beside the Title', checked: !inline && pl.top === 'title', disabled: inline, title: 'Its top level with the compound’s title, the title beside it', run: () => void this.setOwn(key, { top: 'title' }) },
      { label: 'Below the Title', checked: !inline && pl.top === 'below', disabled: inline, title: 'Its top level with the first line under the title', run: () => void this.setOwn(key, { top: 'below' }) },
    ];
  }

  private wrapItems(key: string): MenuItem[] {
    const pl = placementOf(this.project!.settings, key);
    return [
      { label: 'In Line with Text', checked: pl.position === 'inline', run: () => void this.setWrap(key, 'inline') },
      ...(kindOfKey(key) === 'figures' ? FIGURE_WRAPS : WRAPS).map((v): MenuItem => ({ label: WRAP_NAMES[v], checked: pl.position !== 'inline' && pl.wrap === v, run: () => void this.setWrap(key, v) })),
    ];
  }

  /** Right-click on a structure or figure in the Live Preview. */
  private structureMenu(key: string, x: number, y: number): void {
    const p = this.project;
    if (!p) return;
    const own = Object.keys(ownPlacement(p.settings, key)).length > 0;
    const c = p.compounds.find((k) => structureKey(k.id) === key);
    showContextMenu(x, y, [
      ...(c ? [{ label: 'Edit Structure', run: () => this.editStructure(c) }, null] : []),
      { label: 'Wrap Text', items: this.wrapItems(key) },
      { label: 'Position', items: this.positionItems(key) },
      { label: 'Reset to Project Default', disabled: !own, run: () => void this.placeChange(() => storeOwnPlacement(p.settings, key, null)) },
      { label: kindOfKey(key) === 'figures' ? 'Apply to All Figures' : 'Apply to All Structures', run: () => this.placeCommand('apply-all', null) },
    ], { run: () => {} });
  }

  /** A value typed in a ribbon box for the table or figure picked so far goes to that one before another is picked. */
  private leaveField(mine: (field: string) => boolean): void {
    const typing = document.activeElement;
    if (typing instanceof HTMLInputElement && typing.dataset.siField && mine(typing.dataset.siField)) typing.blur();
  }

  /** A figure picked (or none): the Picture Format tab shows (or goes), with that figure's width. */
  private figureChosen(f: SiFigureEditor | null): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="figure"]')!;
    if (f !== this.activeFigure) this.leaveField((x) => x === 'fig-width');
    // (a structure picked in the Live Preview lets go: one Picture Format at a time)
    if (f && this.placedStructure) this.preview?.letGo();
    this.activeFigure = f;
    tab.hidden = !f;
    if (!f && tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
    if (!f) return;
    const w = this.ribbon.querySelector<HTMLInputElement>('[data-si-field="fig-width"]')!;
    const st = f.state;
    w.value = st.width ? cmShown(st.width) : '';
    // (Reset Picture only does something to a cropped or rotated picture)
    for (const reset of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-fig="reset-picture"]')) reset.disabled = !st.edited;
    this.figurePlaceState();
  }

  /** The Figure tab's Wrap Text showing the figure's. */
  private figurePlaceState(): void {
    const p = this.project, f = this.activeFigure;
    if (!p || !f) return;
    const pl = placementOf(p.settings, figureKey(f.id));
    this.ribbon.querySelector<HTMLSelectElement>('select[data-si-figplace-wrap]')!.value = pl.position === 'inline' ? 'inline' : pl.wrap;
  }

  private tableState(t: SiTableEditor): void {
    if (t !== this.activeTable) return;
    const st = t.state;
    const head = this.ribbon.querySelector<HTMLInputElement>('[data-si-field="head"]')!;
    head.value = String(st.headRows);
    head.max = String(st.rows);
    const w = this.ribbon.querySelector<HTMLInputElement>('[data-si-field="width"]')!;
    w.value = st.width ? cmShown(st.width) : '';
    w.disabled = st.width === null;
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-tbl="remove-picture"]')) b.disabled = st.width === null;
    const active = document.activeElement;
    const cw = this.ribbon.querySelector<HTMLInputElement>('[data-si-field="col-width"]')!;
    if (cw !== active) cw.value = st.colWidth === null ? '' : cmShown(st.colWidth);
    cw.placeholder = st.colWidth === null ? 'Auto' : '';
    const shade = this.ribbon.querySelector<HTMLInputElement>('[data-si-field="shade"]')!;
    if (shade !== active) shade.value = st.fill ?? '#ffffff';
    const press = (cmd: string, on: boolean) => { for (const b of this.ribbon.querySelectorAll<HTMLElement>(`[data-si-tbl="${cmd}"]`)) b.setAttribute('aria-pressed', String(on)); };
    for (const v of ['top', 'center', 'bottom']) press(`valign-${v}`, st.valign === v);
    press('painter', this.tableUI.painting);
    press('gridlines', this.gridlines);
    showPen(this.penControls(), this.tableUI.pen);
  }

  /** Table Design ▸ Borders: the pen's controls. */
  private penControls(): PenControls {
    return penControlsIn(this.ribbon, (k) => `[data-si-pen="${k}"]`);
  }

  private static PLAIN_BOX = 'This box holds plain text. Click in a text box first (a procedure, a report, a section’s text or a table’s cell).';

  /** Bold, italic, underline, subscript or superscript on the text being typed (the ribbon's Font buttons). */
  private format(cmd: string, value?: string): void {
    // (never the text box, or the preview, typed in before it)
    if (this.plainTyped()) { this.host.flash(SiMode.PLAIN_BOX); return; }
    // (where the person last typed in the Live Preview: formatted there, kept across compiles)
    const pv = this.previewTyped;
    if (pv) { void this.formatPreview(pv, cmd, value); return; }
    if (SI_FONT_OFF.includes(cmd)) { this.host.flash(SI_FONT_REASON, 6000); return; }
    if (!this.restoreTyping()) { this.host.flash('Click in a text box first (a procedure, a report, a section’s text or a table’s cell).'); return; }
    if (cmd === 'clear') { document.execCommand('removeFormat'); return; }
    if (cmd === 'formula') { this.formulaStyle(); return; }
    if (cmd === 'charges') { this.raiseCharges(); return; }
    document.execCommand(cmd);
  }

  /** A Font group command on the Live Preview's selection (si-preview.ts format). */
  private async formatPreview(pv: SiPreview, cmd: string, value?: string): Promise<void> {
    // (Undo names the command)
    const names: Record<string, string> = { bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough', subscript: 'Subscript', superscript: 'Superscript', clear: 'Clear All Formatting', font: 'Font', size: 'Font Size', grow: 'Increase Font Size', shrink: 'Decrease Font Size', color: 'Font Color', 'small-caps': 'Small Caps', highlight: 'Highlight' };
    const TOGGLES = { bold: 'bold', italic: 'italic', underline: 'underline', strike: 'strike', subscript: 'sub', superscript: 'sup', 'small-caps': 'smallCaps' } as const;
    if (Object.hasOwn(TOGGLES, cmd)) { await pv.toggleLook(TOGGLES[cmd as keyof typeof TOGGLES], names[cmd]); pv.input.focus(); return; }
    if (!(await pv.ready())) return;
    let look: FormatLook | 'clear' | null = null;
    switch (cmd) {
      case 'clear': look = 'clear'; break;
      case 'font': look = value?.trim() ? { font: value.trim() } : null; break;
      case 'size': { const n = Number(value); look = n > 0 && n <= 400 ? { size: n } : null; break; }
      case 'grow': case 'shrink': {
        const by = cmd === 'grow' ? 1 : -1, base = defaultStyles().Normal.size ?? 11;
        const parts = pv.selectionSizes();
        if (parts.length > 1) {
          // text of several sizes: each stretch steps from its own size, all in one Undo step
          await pv.formatEach(parts.map((p) => ({ start: p.start, end: p.end, look: { size: stepSize(p.size ?? base, by) } })), cmd === 'grow' ? 'Increase Font Size' : 'Decrease Font Size');
        } else look = { size: stepSize(pv.selectionValue('size') ?? base, by) };
        break;
      }
      case 'color': look = value ? { color: value } : null; break;
      case 'highlight': look = { highlight: pv.selectionHas('highlight') ? '' : '#ffff00' }; break;
      default:
        this.host.flash('In the Live Preview: Bold, Italic, Underline, Strikethrough, Subscript, Superscript, Small Caps, Highlight, Font, Size, Color and Clear All Formatting. Other changes are made on the SI page.', 7000);
        return;
    }
    if (look) await pv.format(look, names[cmd] ?? 'Format');
    pv.input.focus();
  }

  /** The Font group's font, size and color: for the Live Preview's text when that is where the person is typing; greyed (with why) on the SI page. */
  private fontState(): void {
    const on = !!this.previewTyped;
    for (const el of this.ribbon.querySelectorAll<HTMLButtonElement | HTMLSelectElement>('[data-si-para], [data-si-pv]')) el.disabled = !on;
    // (Link and Equation, greyed, say why in their tooltip)
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-pv]')) {
      b.dataset.tip ??= b.title;
      b.title = on ? b.dataset.tip : `${b.dataset.tip}\n\n${SI_PV_REASON}`;
    }
    const pg = this.ribbon.querySelector<HTMLElement>('.si-para-group');
    if (pg) { if (on) pg.removeAttribute('title'); else pg.title = SI_PARA_REASON; }
    for (const brush of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si-paint]')) brush.disabled = !on;
    if (!on) this.preview?.stopPainting();
    paintCanRun(this.ribbon.querySelectorAll<HTMLButtonElement>('button[data-si-fmt]'), 'siFmt', (c) => (SI_FONT_OFF.includes(c) ? (on ? null : SI_FONT_REASON) : undefined));
    if (on) {
      for (const el of this.ribbon.querySelectorAll<HTMLInputElement>('.rb-font-group input[data-si-fmt]')) {
        el.disabled = false;
        (el.closest('label') ?? el).title = el.dataset.siFmt === 'color' ? 'Text Color (selected text in Live Preview)' : el.dataset.siFmt === 'size' ? 'Font size in points (selected text in Live Preview)' : 'Font (selected text in Live Preview)';
      }
    } else siFontBoxes(this.ribbon, defaultStyles().Normal);
  }

  /** Home ▸ Paragraph on the Live Preview's paragraphs (greyed on the SI page, whose text takes the journal style's paragraphs). */
  private async paragraph(cmd: string, value?: string): Promise<void> {
    const pv = this.previewTyped;
    if (!pv) { this.host.flash(SI_PARA_REASON, 6000); return; }
    if (cmd === 'box') { this.paragraphBox(); return; }
    // (what it toggles or steps from is read from the text shown: the last change shown first)
    if (!(await pv.ready())) return;
    const INDENT = 36;
    /** The paragraphs selected with the whole of the list items they are in, their Shift+Enter lines too (as Document mode's Bullets). */
    const items = (): [number, number] => wholeItems(pv.allParas(), pv.selectedParaRange() ?? [0, 0]);
    /** A list taken off: its bullet and number format too, so they don't come back with the next list. */
    const listOff = (patch: Partial<ParaStyle>): Partial<ParaStyle> => ('list' in patch && !patch.list ? { ...patch, bullet: undefined, scheme: undefined } : patch);
    switch (cmd) {
      case 'left': case 'center': case 'right': case 'justify': await pv.paraFormat({ align: cmd }, ALIGN_NAMES[cmd]); break;
      // (each paragraph a step from its own indent, a list item a level in or out, as Document mode's Increase and Decrease Indent)
      case 'indent': case 'outdent': await pv.paraFormat((p) => paraLookOf(indentPatch(p, cmd === 'indent' ? 1 : -1, INDENT)), cmd === 'indent' ? 'Increase Indent' : 'Decrease Indent'); break;
      // (a height in points taken off too, as Document mode's Line Spacing does; Single kept as 1, over the journal style's)
      case 'line': { const n = Number(value); if (n > 0) await pv.paraFormat({ line: n, linePt: '', lineRule: '' }, 'Line Spacing'); break; }
      case 'page-break': await pv.paraFormat({ pageBreak: !pv.paraValue('pageBreak') }, 'Page Break', { one: true }); break;
      case 'bullets': case 'numbering': {
        const range = items(), of = pv.allParas().slice(range[0], range[1] + 1);
        await pv.paraFormat(paraLookOf(listOff(listPatch(of, cmd === 'bullets' ? 'bullet' : 'number'))), cmd === 'bullets' ? 'Bullets' : 'Numbering', { range });
        break;
      }
      case 'bulletlib': if (value) await pv.paraFormat({ list: 'bullet', bullet: value === 'default' ? '' : BULLET_LIBRARY[Number(value)] ?? '' }, 'Bullets', { range: items() }); break;
      case 'multilevel': {
        if (!value) break;
        // (a number format is for the whole list, as in Document mode: the numbered items next to those selected take it too)
        const sel = items();
        await pv.paraFormat({ list: 'number', scheme: LIST_SCHEMES.find((x) => x.id === value)?.id ?? '' }, 'Multilevel List', { range: numberedListRange(pv.allParas(), sel[0], sel[1]) });
        break;
      }
      case 'tabs': {
        // Document mode's Tabs window, on the paragraphs selected
        const tabs = await editTabStops(pv.currentPara()?.tabs ?? []);
        pv.input.focus();
        if (tabs) await pv.paraFormat({ tabs }, 'Tabs');
        return;
      }
    }
    pv.input.focus();
  }

  /** A paragraph change as Document mode makes it (undefined takes a setting off) on the Live Preview's paragraphs, once the last change shows. */
  private async previewParas(pv: SiPreview, patch: Partial<ParaStyle>, what: string): Promise<boolean> {
    return (await pv.ready()) && pv.paraFormat(paraLookOf(patch), what);
  }

  /** Home ▸ Paragraph's corner box: Word's Paragraph settings (Document mode's, para-rows.ts) for the Live Preview's paragraphs. */
  private paraBox: { box: FloatBox; update: () => void } | null = null;

  private paragraphBox(): void {
    if (!this.paraBox) {
      const box = new FloatBox('Paragraph', () => {});
      box.el.querySelector<HTMLElement>('.fb-pin')?.toggleAttribute('hidden', true);
      const sec = el('div', 'dp-section si-para-box');
      box.body.append(sec);
      const kit = new PanelFields(() => this.preview?.input.focus());
      const update = buildParaRows(sec, kit, {
        // (its alignment as it shows: the style's when it has none of its own)
        para: () => this.previewTyped?.effectivePara() ?? null,
        all: () => this.previewTyped?.effectiveParas() ?? [],
        apply: (patch) => {
          const pv = this.previewTyped;
          // (Left is set as left: the SI's own paragraphs are justified)
          if (pv) void this.previewParas(pv, 'align' in patch && !patch.align ? { ...patch, align: 'left' } : patch, 'Paragraph');
        },
      }, { linesId: 'si-para-lines' });
      this.paraBox = { box, update };
    }
    const { box, update } = this.paraBox;
    if (box.open) { box.close(); return; }
    update();
    box.show(this.ribbon.querySelector<HTMLElement>('[data-si-para="box"]'));
  }

  /** The Font group's corner button: in the Live Preview, Document mode's Font box without the text effects (an SI doesn't print them); on the SI page, Project Settings ▸ Output. */
  private fontBox: FontBox | null = null;

  private fontLauncher(at: HTMLElement): void {
    if (this.plainAt && this.typedIn === 'preview') { this.host.flash(SiMode.PLAIN_BOX); return; }
    if (!this.previewTyped) { this.fontBox?.close(); this.projectSettings('output'); return; }
    this.fontBox ??= new FontBox({
      look: () => this.previewTyped?.fontLook() ?? null,
      apply: (patch) => {
        const pv = this.previewTyped;
        if (!pv) return;
        // (undefined takes a look off: as 0 spacing and kerning back on, kept across compiles)
        const look: RunFormatLook = {};
        if ('spacing' in patch) look.spacing = patch.spacing ?? 0;
        if ('noKern' in patch) look.noKern = patch.noKern ?? false;
        if (Object.keys(look).length) void pv.format(look, 'spacing' in look ? 'Character Spacing' : 'Kerning');
      },
      changeCase: (mode: rt.CaseMode) => { void this.previewTyped?.changeCase(mode); },
      allCaps: () => { const pv = this.previewTyped; if (pv) void pv.format({ allCaps: !pv.selectionHas('allCaps') }, 'All Caps'); },
    }, { effects: false });
    this.fontBox.toggle(at);
  }

  /** The caret moved in the Live Preview: Bullets and Numbering pressed or not, and the Ruler, Paragraph and Font boxes showing its paragraph and words. */
  private previewParaState(): void {
    const pv = this.previewTyped;
    const list = pv?.paraValue('list');
    for (const b of this.ribbon.querySelectorAll('[data-si-para="bullets"]')) b.setAttribute('aria-pressed', String(list === 'bullet'));
    for (const b of this.ribbon.querySelectorAll('[data-si-para="numbering"]')) b.setAttribute('aria-pressed', String(list === 'number'));
    this.ruler?.update();
    if (this.paraBox?.box.open) this.paraBox.update();
    if (this.fontBox?.open) this.fontBox.refresh();
  }

  /** View ▸ Ruler over the Live Preview (Document mode's ruler); dragging its indents and tab stops formats the paragraphs as Home ▸ Paragraph does. */
  private ruler: Ruler | null = null;
  /** A change made on the Ruler that the preview doesn't show yet (to the paragraph `para`): the next click builds on it. */
  private rulerPending: { para: number; patch: Partial<ParaStyle> } | null = null;
  private rulerFrame = 0;

  private setRuler(on: boolean): void {
    siPreviewPrefs.ruler = on;
    siPreviewPrefs.save?.();
    if (this.ruler) this.ruler.shown = on;
    this.viewState();
    requestAnimationFrame(() => this.live.view?.resize());
  }

  /** Home ▸ Paste ▾: Word's paste options (as Document mode's), where the person was typing. */
  private pasteMenu(at: HTMLElement): void {
    const r = at.getBoundingClientRect();
    const run: Record<string, () => void> = {
      'paste-keep': () => void this.clipboardCommand('paste'),
      'paste-text-only': () => void this.pasteTextOnly(),
      'paste-picture': () => void this.run('new-figure-paste'),
    };
    // (Paste as Picture always offered: it says so when the clipboard has no picture or drawing)
    popupMenu(r.left, r.bottom + 2, wordPasteChoices('si').map((c) => (c ? [c.label, run[c.cmd], c.enabled] : null)));
  }

  /** Whether a plain box takes no changes (said). */
  private isLocked(field: HTMLInputElement | HTMLTextAreaElement): boolean {
    if (field.readOnly || field.disabled) this.host.flash('This box can’t be changed.');
    return field.readOnly || field.disabled;
  }

  /** The same of the text box typed in (a read-only project's). */
  private boxLocked(): boolean {
    // (a box of a page left since is not the one typed in)
    const locked = !!this.typing?.isConnected && this.typing.contentEditable === 'false';
    if (locked) this.host.flash('This box can’t be changed.');
    return locked;
  }

  /** Asked before the clipboard is read: whether what is typed in is then still the same box or preview of the same project, so that nothing is pasted in another. */
  private stillThere(): () => boolean {
    const field = this.plainTyped(), pv = this.previewTyped, box = this.typing, project = this.project;
    return () => this.plainTyped() === field && this.previewTyped === pv && this.typing === box && this.project === project;
  }

  /** Paste ▸ Keep Text Only (Ctrl+Shift+V): the copied words without their formatting. */
  private async pasteTextOnly(): Promise<void> {
    if (this.host.copyRefused?.()) { this.host.flash(NO_TEXT_IN_DRAWING); return; }
    const field = this.plainTyped(), pv = this.previewTyped, there = this.stillThere();
    if (field ? this.isLocked(field) : !pv && this.boxLocked()) return;
    const t = await this.clipboardText();
    if (t === null) return;
    if (field) { if (this.plain === field && this.plainTyped()) this.typeInPlain(field, t); return; }
    if (!there()) return;
    if (pv) { pv.pasteText(t); return; }
    if (!this.restoreTyping()) { this.host.flash('Click in a text box on the SI page, or in the Live Preview, first.'); return; }
    typeInto(this.typing!, t, (m) => this.host.flash(m));
  }

  /** Insert ▸ Link and Insert ▸ Equation, in the Live Preview's text (greyed on the SI page, whose fields hold neither). */
  private async previewInsert(cmd: string): Promise<void> {
    const pv = this.previewTyped;
    if (!pv) { this.host.flash(SI_PV_REASON, 6000); return; }
    if (!(await pv.ready())) return;
    if (cmd === 'link') await pv.editLink();
    else if (cmd === 'equation') await pv.insertEquation();
    pv.input.focus();
  }

  /** The places in the SI a link can go to: each compound (its ID and name) and each figure, table and scheme (its label), by the bookmark the compile puts on it. */
  private linkPlaces(): LinkPlace[] {
    const p = this.project;
    if (!p) return [];
    const out: LinkPlace[] = [];
    const cs = p.compounds;
    if (cs.length) {
      out.push({ link: '', label: 'Compounds' });
      for (const c of cs) { const name = compoundName(c); out.push({ link: `#${compoundBookmark(c.id)}`, label: `${this.idOf(c)}${name ? ` ${name.length > 60 ? name.slice(0, 59) + '…' : name}` : ''}`, depth: 1 }); }
    }
    const objs = [...this.objLabels].filter(([, l]) => l);
    if (objs.length) {
      out.push({ link: '', label: 'Figures, Tables and Schemes' });
      for (const [id, label] of objs) out.push({ link: `#${siMark(id)}`, label, depth: 1 });
    }
    return out;
  }

  /** A link's place in this SI ("#si_…"): shown in the Live Preview when it is there, else its compound's page chosen; false when it is gone. */
  goToPlace(link: string): boolean {
    const p = this.project;
    if (!p || !link.startsWith('#')) return false;
    const name = link.slice(1);
    if (this.preview?.goToMark(name)) return true;
    const c = p.compounds.find((x) => compoundBookmark(x.id) === name);
    if (c) { this.go({ kind: 'compound', id: c.id }); return true; }
    return false;
  }

  /** A link's place in this SI, named for its tooltip (a compound's ID, a figure's label). */
  placeName(link: string): string | null {
    const p = this.project;
    if (!p || !link.startsWith('#')) return null;
    const name = link.slice(1);
    const c = p.compounds.find((x) => compoundBookmark(x.id) === name);
    if (c) return `Compound ${this.idOf(c)}`;
    for (const [id, label] of this.objLabels) if (siMark(id) === name) return label;
    return null;
  }

  /** Format Painter (Home ▸ Clipboard): a click paints once, a double-click keeps painting until Esc; pressed again, it stops. */
  private formatPainter(keep: boolean): void {
    const pv = this.previewTyped;
    if (!pv) { this.host.flash('Format Painter works in the Live Preview: select the text whose formatting you want to copy first.', 6000); return; }
    if (pv.painting && !keep) { pv.stopPainting(); return; }
    pv.startPainting(keep);
  }

  /**
   * A copy of what is selected, inside copies of the bold, italic, raised and lowered elements the
   * whole selection is in (a selection within one has the text alone in it, which would pass for
   * plain). Gives the innermost: its contents are what goes back over the selection (putBack).
   */
  private copyInPlace(r: Range): HTMLElement {
    const copy = document.createElement('div');
    let inner: HTMLElement = copy;
    const round: HTMLElement[] = [];
    for (let n: Node | null = r.commonAncestorContainer; n && !(n instanceof HTMLElement && n.classList.contains('si-rich')); n = n.parentNode) if (n instanceof HTMLElement && (raisedBy(n) || italicBy(n) || n.style.fontStyle)) round.unshift(n);
    for (const x of round) { const c = x.cloneNode(false) as HTMLElement; inner.append(c); inner = c; }
    inner.append(r.cloneContents());
    return inner;
  }

  /** The selected plain text, for a command that lowers or raises some of it; null (and said) when there is none, or a mention or a tag is in it. */
  private plainSelection(none: string, name: string): Range | null {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) { this.host.flash(none); return null; }
    const r = sel.getRangeAt(0);
    // (from one box into another: neither is changed)
    if (r.commonAncestorContainer instanceof Element && !r.commonAncestorContainer.closest('.si-rich') && r.commonAncestorContainer.querySelector('.si-rich')) { this.host.flash(`Select text in one box only: ${name} changes one box at a time.`); return null; }
    if (r.cloneContents().querySelector(NOT_PLAIN)) { this.host.flash(`Select plain text only: ${name} leaves compound mentions, citations and the tags of figures and tables as they are.`); return null; }
    // (over several paragraphs, from the first word to the last: a triple-click ends at the start of the
    // paragraph after it, and the browser drops a space put back at the edge of a paragraph)
    const worded = textIn(r).filter((n) => n.data.slice(n === r.startContainer ? r.startOffset : 0, n === r.endContainer ? r.endOffset : n.length).trim());
    const from = worded[0], to = worded[worded.length - 1];
    if (!from || (lineAt(from) === lineAt(to) && lineAt(r.startContainer) === lineAt(r.endContainer))) return r;
    const got = document.createRange();
    let i = from === r.startContainer ? r.startOffset : 0, j = to === r.endContainer ? r.endOffset : to.length;
    while (i < from.length && !from.data[i].trim()) i++; // bounded: i grows to the end of the text
    while (j > 0 && !to.data[j - 1].trim()) j--; // bounded: j falls to 0
    got.setStart(from, i);
    got.setEnd(to, j);
    return got;
  }

  /**
   * The selected text put back changed (`copy`, of `r`), as typing is, so Ctrl+Z takes it back. Over several
   * paragraphs the first character stays where it is: with all of a heading or an aligned paragraph
   * selected, the browser would put the paragraphs after it into it. False when that character is itself changed.
   */
  private putBack(r: Range, copy: HTMLElement): boolean {
    const sel = getSelection()!, look = lookAround(r.commonAncestorContainer, (n) => n instanceof HTMLElement && n.classList.contains('si-rich'));
    if (lineAt(r.startContainer) !== lineAt(r.endContainer) && r.startContainer instanceof Text && !leaveFirst(r, copy)) return false;
    sel.removeAllRanges();
    sel.addRange(r);
    // (a space that ends a paragraph is kept as the browser keeps one typed there)
    for (const x of [...copy.children].filter((d) => d.tagName === 'DIV').slice(0, -1)) { const last = textIn(x as HTMLElement).pop(); if (last?.data.endsWith(' ')) last.replaceData(last.length - 1, 1, '\u00a0'); }
    // (in the bold, italic and underline round it, which the browser leaves out)
    const html = ([['u', look.underline], ['i', look.italic], ['b', look.bold]] as const).reduce((x, [tag, on]) => (on ? `<${tag}>${x}</${tag}>` : x), copy.innerHTML);
    const at = r.commonAncestorContainer, box = (at instanceof HTMLElement ? at : at.parentElement)?.closest<HTMLElement>('.si-rich');
    const done = box ? changeSelected(box, () => putHtml(box, html)) : document.execCommand('insertHTML', false, html);
    // (a heading's text put back in it is given its size again by the browser, on top of the heading's)
    box?.querySelectorAll<HTMLElement>('span[style]').forEach((x) => { x.style.fontSize = ''; });
    if (box && done) caretPast(box);
    return true;
  }
  private static FIRST_LETTER = 'The selection starts with a character to lower, raise or put in italics: select that paragraph alone first.';

  /** Formula style on the selected text: numbers lowered (CH₂Cl₂), charges raised (PF₆⁻), as the other modes do. */
  private formulaStyle(): void {
    // (a mention, citation or structure in the selection is left as it is: plain text only)
    const r = this.plainSelection('Select the formula first (CH2Cl2, PF6-), then Formula Style.', 'Formula Style');
    if (!r) return;
    // only the numbers and charges are wrapped, where they are: bold, italic and underline round them stay (F5b-R04)
    const copy = this.copyInPlace(r);
    let isChanged = false;
    for (const x of paragraphsIn(copy)) if (formulaStyleRange(x)) isChanged = true;
    if (!isChanged) { this.host.flash('Nothing to change: the selection has no numbers or charges to lower or raise.'); return; }
    if (!this.putBack(r, copy)) this.host.flash(SiMode.FIRST_LETTER);
  }

  /** Raise Charge Digits on the selected text (text/charge-digits.ts): each ion's charge digits and sign raised, as typing is (Ctrl+Z takes it back). */
  private raiseCharges(): void {
    const r = this.plainSelection('Select the ions first (Fe³⁺, SO₄²⁻), then Raise Charge Digits.', 'Raise Charge Digits');
    if (!r) return;
    const copy = this.copyInPlace(r);
    // (text lowered or raised by hand is left as it is)
    if (copy.closest('sub, sup')) { this.host.flash('Nothing to change: the selected text is lowered or raised already.', 6000); return; }
    // (the paragraphs in one text, with a line break between them that is in no node)
    const at: ([Text, number] | null)[] = [];
    let text = '', line: Node | null = null;
    const breaks = [...copy.querySelectorAll('br')];
    for (const n of textIn(copy)) {
      const mine = lineAt(n, copy);
      let broken = false;
      while (breaks.length && breaks[0].compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) { breaks.shift(); broken = true; } // bounded: each turn takes one off
      if (text && (broken || mine !== line)) { at.push(null); text += '\n'; }
      line = mine;
      for (let i = 0; i < n.data.length; i++) at.push([n, i]);
      text += n.data;
    }
    const up = (i: number) => !!at[i] && raisedAt(at[i]![0]) === 'sup';
    const edits = chargeDigitEdits(text, up, 0, text.length, (i) => !!at[i] && raisedAt(at[i]![0]) === 'sub');
    if (!edits.length) { this.host.flash(chargeNote.text || 'Nothing to change: the selection has no charges to raise (Fe³⁺, SO₄²⁻).', 6000); return; }
    // each raised character in a <sup> of its own, from the end so earlier places stay put; any <sub> round it is left
    for (const e of [...edits].sort((x, y) => y.start - x.start)) {
      const [node, i] = at[e.start]!;
      const rest = node.splitText(i);
      rest.splitText(1);
      const sup = document.createElement('sup');
      // (not the one the whole selection is in, which stays round what is put back: a raised part in it is raised)
      let sub: HTMLElement | null = null;
      for (let n = rest.parentElement; n && n !== copy; n = n.parentElement) if (raisedBy(n) === 'sub') sub = n; // bounded: up to the copy
      if (sub) {
        // (out of a lowered run: the <sub> split round it, the bold or italics between them kept on both sides and on it)
        const cut = document.createRange();
        cut.setStartAfter(rest);
        cut.setEndAfter(sub);
        const after = cut.extractContents();
        cut.setStartBefore(rest);
        cut.setEndAfter(sub);
        sup.append(...cut.extractContents().firstChild!.childNodes);
        // (nor in a lowered run within that one)
        for (const x of sup.querySelectorAll<HTMLElement>('*')) if (raisedBy(x) === 'sub') x.replaceWith(...x.childNodes);
        sub.after(sup, after);
        // (and nothing left empty by the cut)
        for (const half of [sub, sup.nextElementSibling]) for (const x of half ? [half, ...half.querySelectorAll('b, i, u, em, strong, sub, sup, span')] : []) if (!x.textContent && !x.querySelector('br')) x.remove();
      } else { rest.replaceWith(sup); sup.append(rest); }
    }
    if (!this.putBack(r, copy)) this.host.flash('The selection starts with a digit or sign to raise: select that paragraph alone first.');
    else if (chargeNote.text) this.host.flash(chargeNote.text, 6000);
  }

  /** The plain field last typed in, with the keys (null: an SI text box, or the Live Preview, was). Its own selection is where it was. */
  private plain: HTMLInputElement | HTMLTextAreaElement | null = null;
  private get plainAt(): HTMLInputElement | HTMLTextAreaElement | null {
    const at = this.plain;
    // (nor one in the Live Preview, once that is folded away)
    return !at?.isConnected || at.closest('[hidden]') || (this.pane.classList.contains('si-live-off') && this.live.el.contains(at)) ? null : at;
  }
  /** That field, given the keys again. */
  private plainTyped(): HTMLInputElement | HTMLTextAreaElement | null {
    const at = this.plainAt;
    if (at && document.activeElement !== at) at.focus();
    return at;
  }

  /** Put the typing back where it was in the last SI text box (false when there is none). */
  private restoreTyping(): boolean {
    const box = this.typing;
    if (!box?.isConnected) return false;
    if (document.activeElement !== box) box.focus();
    const r = this.typingAt;
    if (r && box.contains(r.startContainer)) { const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(r); }
    return true;
  }

  /** Text put in a plain field as if typed there (Ctrl+Z takes it back): on one line, unless it holds several. */
  private typeInPlain(field: HTMLInputElement | HTMLTextAreaElement, text: string): void {
    if (field.readOnly || field.disabled) { this.host.flash('This box can’t be changed.'); return; }
    document.execCommand('insertText', false, field instanceof HTMLInputElement && text.includes('\n') ? text.split('\n').map((x) => x.trim()).filter((x) => x).join(' ') : text);
  }

  /** Type text (a symbol) where the person was typing; false when no SI text box was being typed in. */
  insertText(text: string): boolean {
    const field = this.plainTyped();
    if (field) { this.typeInPlain(field, text); return true; }
    // (typed in the Live Preview last: at its caret)
    const pv = this.previewTyped;
    if (pv) return pv.pasteText(text);
    if (!this.restoreTyping()) { this.host.flash('Click in a text box first, then choose the symbol.'); return false; }
    typeInto(this.typing!, text, (m) => this.host.flash(m));
    return true;
  }

  private get pick(): Pick {
    const st = this.tab?.sheetState as { pick?: Pick } | null;
    return st?.pick ?? { kind: 'project' };
  }
  private set pick(p: Pick) {
    if (this.tab) this.tab.sheetState = { pick: p };
  }

  /** Show this tab's project (null: another kind of tab shows). */
  show(tab: Tab | null): void {
    // (what was being typed in the tab left is saved to its own project, in the background)
    if (this.tab && this.tab !== tab) void this.leaving(this.tab.si!);
    // (the Live Preview's Paragraph and Font boxes are for the tab left: closed, as Document mode's are)
    if (this.tab !== tab) { this.paraBox?.box.close(); this.fontBox?.close(); }
    this.tab = tab && tab.si ? tab : null;
    this.pane.hidden = this.ribbon.hidden = !this.tab;
    this.mentionTip.hide();
    this.showZoom(!!this.tab);
    // (no project shows: no project's words are spelled right, and the next project shown reads its own)
    if (!this.tab) { setSiDictionary(null); this.dictFor = null; return; }
    this.use(this.tab.si!);
    // (the Live Preview still holds the other project until this one is compiled, which may fail: not shown, nor typed into)
    if (this.preview && !this.preview.holds(this.tab.si)) {
      this.preview.lock('The Live Preview is not up to date yet: wait a moment, then type.');
      const L = this.live;
      L.shown = '';
      L.host.hidden = true;
      L.empty.hidden = false;
      L.empty.textContent = 'Updating…';
    }
    this.shownKey = '';
    this.refresh();
    setSiTypesOff(this.project ? siTypesOff(this.project.settings) : undefined);
    void this.loadDictionary();
    // (what could not be written as this tab was left)
    const p = this.tab.si!, k = this.kept(p);
    if (k.held.length) {
      this.tryHeld(p);
      void k.queue.then(() => { if (this.project === p && k.held.length) this.host.flash(`${this.heldTexts(k.held)} could not be saved yet, and is not on the page. Chemweave tries again at each save.`, 12000); });
    }
    if (k.isLacking) this.sayLacking(p);
  }
  private sayLacking(p: SiProject): void {
    this.kept(p).isLacking = false;
    this.host.flash(`The last change to ${this.tab?.name ?? 'the project'} could not be written when its tab was left. Check it, and make the change again.`, 12000);
  }

  /** The tab of a project is left: what is typed is saved, and what can't be stays with the project, which is unsaved until it is. */
  private async leaving(p: SiProject): Promise<void> {
    const k = this.kept(p), lost = (): number => k.failed + p.refusals - k.heldCount, was = lost();
    await this.saved(p);
    if (!this.keptOf.has(p)) return;
    k.typed.look();
    if (lost() > was) k.isLacking = true;
    if (k.isLacking || k.held.length) this.host.notAll?.(p);
    // (its tab shows again already)
    if (k.isLacking && this.project === p) this.sayLacking(p);
  }

  /** The changes of a project that could not be written before are tried again, in the order they were made. */
  private tryHeld(p: SiProject): void {
    for (const h of [...this.kept(p).held]) void this.actOn(p, h, true);
  }
  /** Kept changes that aren't written any more, as something newer, or another program's, is in the project: never put over that, but given back to the person. */
  private passHeld(p: SiProject, before: Held[], isTheirs = false): void {
    const k = this.kept(p), left = k.held.filter((h) => before.includes(h));
    k.held = k.held.filter((h) => !left.includes(h));
    this.giveBack(left, isTheirs);
  }
  /** `isTheirs`: another program's version of it is in the project. */
  private giveBack(left: Held[], isTheirs: boolean): void { this.giveBackTexts(left.map((h) => ({ text: heldText(h), html: h.typed?.().shown().html, name: '', isTheirs }))); }
  /** In one message; a text too long for one is given with a button that copies it whole. */
  private giveBackTexts(texts: readonly GivenBack[]): void {
    if (!texts.length) return;
    const said = (most: number): string => {
      const parts = [false, true].flatMap((theirs) => {
        const these = [...new Set(texts.filter((x) => x.isTheirs === theirs).map((x) => `${x.name ? `${x.name}: ` : ''}${this.quoted(x.text, most)}`))];
        return these.length ? [`${these.join(', ')} ${theirs ? `${these.length > 1 ? 'were' : 'was'} not saved, because another program changed the same thing in the project, and its version was kept` : 'could not be saved in the project'}.`] : [];
      });
      return `${parts.join(' ')} Make this change again if you still want it.`;
    };
    if (!texts.some((x) => x.text.trim().length > LONG_TEXT)) { this.host.tell?.(said(LONG_TEXT)); return; }
    void askChoice<'copy' | 'close'>('Text Not Saved', said(200), [{ value: 'close', label: 'Close' }, { value: 'copy', label: 'Copy Text', primary: true }], 'close', 'Copy Text copies what you typed in full, to paste it again.').then(async (pick) => {
      if (pick !== 'copy') return;
      const html = texts.map((x) => x.html ?? Object.assign(document.createElement('div'), { textContent: x.text }).outerHTML).join('');
      // (the clipboard could not be used, which was said: the text is still here)
      if (await this.host.copyRich(texts.map((x) => x.text.trim()).filter(Boolean).join('\n\n'), html) === false) this.giveBackTexts(texts);
    });
  }
  private heldTexts(held: Held[]): string { return held.map((h) => this.quoted(heldText(h))).join(', '); }
  private quoted(text: string, most = LONG_TEXT): string {
    const t = text.trim();
    return t ? `“${t.length > most ? `${t.slice(0, most).replace(/[\uD800-\uDBFF]$/, '')}…` : t}”` : 'A text you emptied';
  }
  /** The record of what is typed on the pages of a project with saves of their own. */
  private typedOf(p: SiProject): TypedTexts {
    const here = (): Kept | undefined => this.keptOf.get(p);
    return new TypedTexts({
      isShown: () => this.project === p,
      isAsking: () => this.asked === p,
      // (a save that ends can start another; not waited for without end while someone types on)
      quiet: async () => { for (let n = 0, q: Promise<void> | undefined; n < 5 && q !== here()?.queue; n++) { q = here()?.queue; await q; await new Promise((r) => { setTimeout(r, 0); }); } },
      giveBack: (texts) => {
        const k = here();
        if (!k || k.isDropped) return;
        this.host.notAll?.(p);
        this.giveBackTexts(texts);
      },
    });
  }
  /** The project's tab closed with Don't Save: what could not be written goes too. */
  dropHeld(p: SiProject): void { const k = this.kept(p); k.held = []; k.isLacking = false; k.isDropped = true; }

  private dictFor: SiProject | null = null;
  /** The project's dictionary.txt, for the spelling and formatting checks (read again after a change, or Undo). */
  private async loadDictionary(again = false): Promise<void> {
    const p = this.project;
    if (!p) { setSiDictionary(null); return; }
    if (!again && this.dictFor === p) return;
    // (another project's words are not this one's, and its Add to Dictionary would write there)
    if (this.dictFor !== p) setSiDictionary(null);
    this.dictFor = p;
    const words = await dictionaryWords(p.folder);
    // (another tab by now: this project's words were not applied, so it is read again when its tab shows)
    if (this.project !== p) { if (this.dictFor === p) this.dictFor = null; return; }
    setSiDictionary({
      words,
      readOnly: p.readOnly,
      add: async (word) => {
        let added = false;
        await this.act(async () => { added = await addDictionaryWord(p.folder, word); }, false);
        return added;
      },
    });
  }

  /**
   * Save what is being typed (text boxes, plain inputs, table cells). The promise is done when
   * every change of the project shown has been written to its folder. `preview`: the Live
   * Preview's typing too (not when only the page is drawn again: the preview's typing stays in it,
   * and writing it early would cut a burst of typing into more than one step of Undo).
   */
  commitAll(preview = true): Promise<void> {
    const done = this.committing(preview);
    this.writing += 1;
    void done.then(() => { this.writing -= 1; }, () => { this.writing -= 1; });
    return done;
  }

  /** Whether something typed in a project, or being written to one, has not reached its folder yet:
   *  the browser page closing asks about it, as the tab reads saved until the writing is done. */
  typingLeft(): boolean { return this.isTyped || this.composing || this.writing > 0 || !!this.preview?.typingLeft() || this.frontTyping(); }

  /** Whether a box of the Cover Page ribbon holds a number typed and not written yet (each waits 700 ms). */
  private frontTyping(): boolean { return this.front?.typingLeft() ?? false; }

  /** What `commitAll` does; it counts the writing itself, for `typingLeft`. */
  private writing = 0;
  private committing(preview: boolean): Promise<void> {
    const p = this.project;
    if (preview) this.isTyped = false;
    for (const f of this.flushers) f();
    // (what was typed in the live preview: written in the queue by itself, after what is on its way, and waited for)
    const typed = preview ? this.preview?.flush() : undefined;
    for (const b of [...this.boxes, ...(this.front?.boxes ?? [])]) b.commit();
    // (and the X-ray and scheme pages' boxes saved when left: their ID, yield, name, table values)
    this.xrayPage?.commit();
    this.schemePage?.commit();
    // (a spectrum's settings, header and caption still being typed)
    this.spectraPage?.commit();
    const others: Promise<unknown>[] = [...this.tables.map((t) => t.commit()), ...this.figures.map((f) => f.commit())];
    if (this.front) others.push(this.front.commit());
    // (an Attachment section's heading and caption, saved when their box is left: still being typed)
    if (this.attachPage) others.push(this.attachPage.commit());
    if (!p) return Promise.all([...others, typed]).then(() => {}, () => {});
    // (the editors' own saves join the project's queue, so they are waited for after the page has gone too)
    const k = this.kept(p);
    k.queue = Promise.all([k.queue, ...others]).then(() => {}, () => {});
    // (the preview's writes join the queue once they are made: then the queue as it is is waited for)
    return typed ? typed.then(() => this.kept(p).queue, () => this.kept(p).queue) : k.queue;
  }

  /** Done when every change made to a project so far is in its folder (the project shown: what is being typed too). */
  saved(p: SiProject | null = this.project): Promise<void> {
    if (!p) return Promise.resolve();
    // (before what is typed now, which is newer)
    this.tryHeld(p);
    return p === this.project ? this.commitAll() : this.kept(p).queue;
  }

  /** How many changes made to a project could not be written to its folder: more after `saved` than before it, and a save made then lacks one. */
  failures(p: SiProject): number { return this.kept(p).failed; }

  /** Whether something typed in a project's Live Preview could not be written to its folder, and is only on the page; or was typed on a page that is gone since. */
  unwritten(p: SiProject): boolean { return !!this.preview?.unwritten(p) || this.kept(p).held.length > 0 || this.kept(p).isLacking; }

  /** A project's tab closed: what was kept for it goes. */
  closed(p: SiProject): void {
    this.preview?.closed(p);
    // (nothing of a project that is closed is reviewed any more: a retry that is waiting its turn gives up)
    this.review?.share(p, null);
    const k = this.keptOf.get(p);
    if (!k) return;
    for (const u of [...k.urls, ...k.lines.values()]) URL.revokeObjectURL(u);
    clearTimeout(k.timer);
    this.keptOf.delete(p);
  }

  /** The pick, when what it picked is gone (deleted, or taken back by Undo): the project's page. */
  private keepPick(): void {
    const p = this.project!;
    const pick = this.pick;
    const there = pick.kind === 'compound' ? p.compounds.some((c) => c.id === pick.id)
      // (an X-ray structure printed under its compound has a page too)
      : pick.kind === 'section' ? p.sections.some((s) => s.id === pick.id) || [...p.anchored.values()].some((l) => l.some((s) => s.id === pick.id))
      : pick.kind === 'scheme' ? p.schemes.some((k) => k.id === pick.id)
      : pick.kind === 'spectra' ? p.compounds.some((c) => c.id === pick.id)
      : true;
    if (!there) this.pick = { kind: 'project' };
  }

  /** Everything again: the tree, the page, the status bar (`only`: a change to this compound's values alone). */
  refresh(only?: SiCompound): void {
    const p = this.project;
    if (!p) return;
    this.keepPick();
    this.report = p.idReport();
    this.check(only);
    this.renderTree();
    const key = JSON.stringify(this.pick);
    // (another page chosen only moves the live preview to it; a page drawn again after a change compiles it again)
    if (key !== this.shownKey) { const changed = this.shownKey === ''; this.shownKey = key; this.renderPage(); this.liveSoon(150, changed); } else { this.relabel(); this.liveSoon(); }
    this.paintWarnings();
    this.status();
    this.paintReview();
    this.projectChecksSoon(p);
  }

  /** The Review tab's parts, made once a shared project is open (si-review.ts). */
  private review: SiReview | null = null;
  /** A project others change too is open, or (null) isn't shared any more: `run` runs what changes its files, with others' changes let in. */
  async showShared(p: SiProject, live: LiveProject | null, run?: (f: () => Promise<Reviewed>) => Promise<Reviewed>): Promise<void> {
    if (this.sharedAs.get(p) !== live && this.sharedAs.has(p)) journalOf(p.folder)?.forgetActs();
    this.sharedAs.set(p, live);
    if (live && !this.review) {
      const { SiReview } = await import('./si-review');
      this.review ??= new SiReview({
        idOf: (at, id) => (at === this.project && this.report ? this.report : at.idReport()).ids.get(id) || null,
        orderOf: (at, owner) => this.placesOf(at).get(owner) ?? -1,
        namesOf: (at) => { const r = at === this.project && this.report ? this.report : at.idReport(); return [...this.placesOf(at).keys()].map((id) => `${id} ${r.ids.get(id) ?? ''}`).join('\n'); },
        go: (owner, what) => this.goToOwner(owner, what),
        pictureOf: (mol) => this.host.pictureOf(mol),
        flash: (text, ms) => this.host.flash(text, ms),
        run: async (at, f) => {
          const go = this.runs.get(at);
          if (!go) throw new Error('this project is not shared any more');
          this.acting++;
          try { await this.saved(at); return await go(f); } finally { this.acting--; }
        },
        // (after what is on its way: a step that is open is ended first)
        did: (at, label, act) => void this.queued(at, async () => journalOf(at.folder)?.did(label, act)).catch((e: unknown) => console.error('That can’t be undone', e)),
        changed: () => { if (this.project) { this.renderTree(); this.paintReview(); this.status(); this.host.changed(); } },
      }, this.pane, this.ribbon);
    }
    // (it was shared as something else, or no more, by the time the Review tab was read)
    if (this.sharedAs.get(p) !== live) return;
    if (live && run) this.runs.set(p, run); else this.runs.delete(p);
    this.review?.share(p, live);
    this.reviewNow(p);
  }
  private readonly sharedAs = new WeakMap<SiProject, LiveProject | null>();
  private readonly runs = new WeakMap<SiProject, (f: () => Promise<Reviewed>) => Promise<Reviewed>>();
  /** How many decisions about others' changes are being made (one can be undone while another is made): what it changes goes in though an Undo is under way. */
  private acting = 0;
  /** Something may have come that changed no file here (a conflict, someone's decision): the tree, the Review tab and the status bar. */
  reviewNow(p: SiProject): void { if (this.review && this.project === p) { this.renderTree(); this.paintReview(); this.status(); } }
  /** A warning about sharing was taken off the project (what it told of is over): the page says it no more. */
  /** What is said about sharing changed: shown on the Project page as it is, without drawing the page again (it may be being typed in). */
  warningsNow(p: SiProject): void {
    if (this.project !== p || this.pick.kind !== 'project') return;
    const sheet = this.page.querySelector('.si-sheet');
    if (!sheet) return;
    const had = sheet.querySelector('.si-warnings');
    if (!p.warnings.length) { had?.remove(); return; }
    const w = had ?? el('div', 'si-warnings');
    w.replaceChildren(...p.warnings.map((m) => el('p', '', m)));
    if (!had) sheet.prepend(w);
  }
  private paintReview(): void {
    const { pick } = this;
    this.review?.paint(this.project, this.page, pick.kind === 'project' || pick.kind === 'references' ? '' : 'id' in pick ? pick.id : '-');
  }
  /** Where each page of a project comes, by what it is of. */
  private placesOf(p: SiProject): ReadonlyMap<string, number> {
    if (this.places?.p === p && this.places.revision === p.revision) return this.places.at;
    const at = new Map<string, number>([['', 0]]), add = (id: string): void => { if (!at.has(id)) at.set(id, at.size); };
    const walk = (l: readonly SiSection[]): void => { for (const s of l) { add(s.id); for (const it of s.items) { add(it.id); if (it.kind === 'scheme') for (const c of it.children) add(c.id); } walk(s.children); } };
    walk(p.top);
    for (const s of p.sections) add(s.id);
    for (const c of p.compounds) add(c.id);
    this.places = { p, revision: p.revision, at };
    return at;
  }
  private places: { p: SiProject; revision: number; at: ReadonlyMap<string, number> } | null = null;
  /** The page of a compound, a section or a scheme ('' for the project's own, where `what` can be its references). */
  private goToOwner(owner: string, what: string): void {
    const p = this.project;
    if (!p) return;
    const to: Pick = !owner ? { kind: what === 'References' ? 'references' : 'project' } : owner.startsWith('c-') ? { kind: 'compound', id: owner } : owner.startsWith('k-') ? { kind: 'scheme', id: owner } : { kind: 'section', id: owner };
    // (its spectra page is of the same compound)
    if (JSON.stringify(to) !== JSON.stringify(this.pick) && !('id' in to && this.pick.kind === 'spectra' && this.pick.id === to.id)) this.go(to);
  }

  /**
   * The labels and the project's own warnings are worked out again when something other than one
   * compound's values changed (never on a field's keystrokes): at once when the Warnings page or
   * the Dashboard shows, else once changes have stopped for a moment.
   */
  private projectChecksSoon(p: SiProject): void {
    const k = this.kept(p);
    if (!k.stale || k.busy) return;
    clearTimeout(k.timer);
    const shown = this.pick.kind === 'warnings' || this.pick.kind === 'dashboard';
    k.timer = window.setTimeout(() => void this.projectChecks(p), shown || !k.labels ? 0 : 1500);
  }

  /** Work out a project's labels and its own warnings (from its folder, after the saves on their way), then show them. */
  private async projectChecks(p: SiProject): Promise<void> {
    const k = this.keptOf.get(p);
    if (!k || k.busy) return;
    k.busy = true;
    k.stale = false;
    try {
      await this.pendingOf(p);
      const labels = await computeLabels(p, {}, p.idReport());
      const list = await projectWarnings(p, labels);
      if (this.keptOf.get(p) !== k) return;
      const sig = (l: SiLabels | null): string => (l ? JSON.stringify(l.items.map((i) => [i.kind, i.id, i.label])) : '');
      const labelsChanged = sig(labels) !== sig(k.labels);
      const changed = labelsChanged || JSON.stringify(list) !== JSON.stringify(k.projectWarnings);
      k.labels = labels;
      k.projectWarnings = list;
      if (!changed || this.project !== p) return;
      // (a figure, table or scheme came or went: the compounds that mention one are checked again)
      if (labelsChanged) this.check();
      this.renderTree();
      this.paintWarnings();
      this.status();
      this.dashRedraw?.();
      if (this.pick.kind === 'warnings') { this.shownKey = JSON.stringify(this.pick); this.renderPage(); }
    } catch (e) {
      console.warn('SI project warnings could not be calculated', e);
    } finally {
      k.busy = false;
      if (k.stale && this.project === p) this.projectChecksSoon(p);
    }
  }

  /** The project's own warnings as last worked out. */
  private get projectWarningsNow(): ProjectWarning[] { return this.project ? this.kept(this.project).projectWarnings : []; }

  /** The status bar's line again (the window sets its own when a tab comes to the front). */
  showStatus(): void { this.status(); }

  // ---------------------------------------------------------------- checks

  /** Work out every compound's warnings again (those whose structure is still being read keep the ones they had). */
  private check(only?: SiCompound): void {
    const p = this.project!;
    let waiting = false;
    const seen = new Set<string>();
    // (a compound's own values changed: the others' warnings stand, once every compound has been checked)
    const k = this.kept(p), before = k.typedHrms;
    k.typedHrms = typedAsCalculated(p, (c) => this.factsOf(c));
    // (typed found m/z values are judged together: one more or less can change what the others' pages say)
    const alike = [...before ?? []].join() === [...k.typedHrms ?? []].join();
    const one = !!only && alike && p.compounds.includes(only) && p.compounds.every((c) => this.warnings.has(c.id));
    for (const c of one ? [only!] : p.compounds) {
      seen.add(c.id);
      let facts: MolFacts | null = null;
      if (p.hasStructure(c)) {
        const mol = this.mols.get(c.id);
        if (mol === undefined || !this.facts.has(mol)) { waiting = true; continue; }
        facts = this.facts.get(mol) ?? null;
      }
      try { this.warnings.set(c.id, allWarnings(p, c, this.report!, facts, this.reportMatches.get(c.id) ?? null, k.labels, k.typedHrms)); } catch (e) { console.warn('SI checks failed for', c.id, e); this.warnings.set(c.id, []); }
    }
    if (!one) for (const id of [...this.warnings.keys()]) if (!seen.has(id)) this.warnings.delete(id);
    if (waiting) void this.loadFacts();
  }

  /** Read the structures not read yet, and what the checks need from them (off the main thread), then check again. */
  private async loadFacts(): Promise<void> {
    const p = this.project;
    if (!p) return;
    const k = this.kept(p);
    // (each project reads its own: one being read in another tab doesn't hold this one up)
    if (k.loading) return;
    k.loading = true;
    try {
      await this.readFacts(p);
    } catch (e) {
      console.warn('SI structures could not be read', e);
    } finally {
      k.loading = false;
    }
    if (this.project === p) { this.refresh(); this.dashRedraw?.(); }
  }

  /** Read a project's structures not read yet, and what the checks need from them. */
  private async readFacts(p: SiProject): Promise<void> {
    const mols = this.kept(p).mols;
    for (const c of [...p.compounds]) {
      if (!p.hasStructure(c) || mols.has(c.id)) continue;
      // (one that can't be read is checked as having none, and the others are still read)
      mols.set(c.id, await p.readStructure(c).catch((e) => { console.warn('SI structure not read', c.id, e); return ''; }));
    }
    const todo = [...new Set([...mols.values()].filter((m) => !this.facts.has(m)))];
    if (!todo.length) return;
    await this.fetchFacts(todo);
  }

  /**
   * Ask the engine for structures' facts and keep them. When it can't answer (it is restarting, it
   * failed to load, or one structure broke it) each structure is asked on its own, so one bad
   * structure doesn't take the others' checks with it; a structure still without an answer is
   * checked with that said where its formula would show, and is asked again once the engine is
   * ready (engineReady). A failure is never kept as if it were the structure's facts.
   */
  private async fetchFacts(todo: string[]): Promise<void> {
    const got = await this.host.siFacts(todo).catch(() => null);
    if (got) { todo.forEach((m, i) => this.facts.set(m, got[i] ?? null)); return; }
    for (const m of todo) {
      const one = await this.host.siFacts([m]).then((r) => r[0] ?? null, (e: unknown) => e instanceof Error ? e : new Error(String(e)));
      if (one instanceof Error && one.message === ENGINE_SKIPPED) {
        // (a structure that broke the engine is left out for the session: not asked again)
        this.facts.set(m, unreadableFacts(`No formula or masses: ${one.message}`));
      } else if (one instanceof Error) {
        this.facts.set(m, unreadableFacts(`No formula or masses for now: ${one.message.replace(/\.?$/, '.')} The checks that need the structure are run again once the chemistry engine is ready.`));
        this.factsFailed.add(m);
      } else this.facts.set(m, one);
    }
  }
  /** Structures whose facts the engine couldn't give: asked again when it is ready. */
  private factsFailed = new Set<string>();

  /**
   * The chemistry engine is ready (at start-up, or after a restart): what it couldn't answer
   * before is asked again, and the open project checked again.
   */
  engineReady(): void {
    for (const m of this.factsFailed) this.facts.delete(m);
    const had = this.factsFailed.size > 0;
    this.factsFailed.clear();
    // (nothing failed, as at an ordinary start-up: no redraw, which could take the focus from a field)
    if (!this.project || !had) return;
    this.warnings.clear();
    this.shownKey = '';
    // (the spectra list waiting for a Ctrl+V keeps the keys: the page drawn again has a new one, given them)
    const list = document.activeElement instanceof HTMLElement && this.page.contains(document.activeElement) && document.activeElement.classList.contains('si-att-list');
    this.refresh();
    if (list) this.page.querySelector<HTMLElement>('.si-field[data-key="spectra"] .si-att-list')?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- for the Canvas (layout C)

  /** The compounds of these SI projects whose structure is each SMILES (RDKit's), as the Canvas's SI card and right-click menu want them. */
  async compoundsFor(tabs: Tab[], smiles: string[]): Promise<Map<string, SiCard[]>> {
    const out = new Map<string, SiCard[]>();
    const want = new Set(smiles.filter(Boolean));
    for (const t of tabs) {
      const p = t.si;
      if (!p) continue;
      await this.readFacts(p);
      let report: IdReport | null = null;
      const typed = typedAsCalculated(p, (c) => this.factsOf(c, p));
      for (const c of p.compounds) {
        const f = this.factsOf(c, p);
        const smi = f?.info?.smiles;
        if (!smi || !want.has(smi)) continue;
        report ??= p.idReport();
        out.set(smi, [...(out.get(smi) ?? []), this.card(t, c, report, f, typed)]);
      }
    }
    return out;
  }

  /** What the Canvas's SI card says about a compound. */
  private card(tab: Tab, c: SiCompound, report: IdReport, facts: MolFacts | null, typed: TypedHrms | null): SiCard {
    const p = tab.si!;
    const k = p.completion(c);
    let warnings: SiWarning[] = [];
    try { warnings = allWarnings(p, c, report, facts, this.kept(p).reportMatches.get(c.id) ?? null, this.kept(p).labels, typed).filter((w) => siShown(w, 'list', siTypesOff(p.settings)) && !isDismissed(c, w)); } catch { /* (shown as none) */ }
    const v = valuesOf(c);
    // (only fields on the compound's page: a removed one isn't in the SI)
    const on = new Set(fieldKeys(c));
    const part = (key: string, sub: string): string => { const x = on.has(key) ? v[key] : undefined; return x && typeof x === 'object' && !Array.isArray(x) ? partText((x as Json)[sub]).trim() : ''; };
    const pct = part('yield', 'percent'), mass = part('yield', 'mass'), unit = part('yield', 'mass_unit');
    const yieldText = [pct ? percentText(pct) : '', mass ? `(${mass}${withUnit(mass, 'mg')[1] ? ` ${unit || 'mg'}` : ''})` : ''].filter(Boolean).join(' ');
    const state = part('physical_state', 'text');
    let hrms = '';
    const [r] = (() => { try { return compoundHrms(p, c, facts); } catch { return [null, '']; } })();
    if (r) {
      const mono = monoisotopic(r);
      hrms = `${adductDisplay(hrmsAdduct((v.hrms as Json | undefined) ?? {}))} ${mono.mz.toFixed(4)}${r.ppm !== null ? ` (${ppmText(r.ppm)}${r.matched && r.matched !== mono ? ` from the ${r.matched.mz.toFixed(4)} peak` : ''})` : ''}`;
    }
    return {
      tab, compoundId: c.id, project: p.title, section: (() => { try { return p.section(c.sectionId).name; } catch { return ''; } })(),
      id: displayId(report, c.id), name: printedName(c), filled: k.filled, total: k.total, missing: k.missing,
      warnings: warnings.map((w) => w.message), yieldText: [yieldText, state].filter(Boolean).join(' · '), hrms,
    };
  }

  /** The Data sections of an SI tab's project, with the compounds that show each ID (by normalizeId; for "as 2b"): more than one when the ID table gives it twice. */
  dataSectionsOf(tab: Tab): { id: string; name: string; ids: Map<string, { id: string; name: string }[]> }[] {
    const p = tab.si;
    if (!p) return [];
    const report = p.idReport();
    return p.dataSections.map((s) => {
      const ids = new Map<string, { id: string; name: string }[]>();
      for (const c of compoundsOf(s)) {
        const shown = normalizeId(displayId(report, c.id)), same = ids.get(shown);
        if (same) same.push({ id: c.id, name: printedName(c) }); else ids.set(shown, [{ id: c.id, name: printedName(c) }]);
      }
      return { id: s.id, name: s.name, ids };
    });
  }

  /** A structure drawn on a Canvas, as a new compound page at the end of a Data section (null: it couldn't be saved). */
  async addFromCanvas(tab: Tab, sectionId: string, molfile: string): Promise<{ id: string; label: string } | null> {
    const p = tab.si;
    if (!p) return null;
    try {
      await this.saved(p);
      // (in the project's queue with every other change, as one step of Undo: never while Undo reads the project again)
      const c = await this.change(p, 'Add from Canvas', async (): Promise<SiCompound> => { const made = await p.addCompound(sectionId); await p.setStructure(made, molfile); return made; });
      this.forgetStructure(c, p);
      if (this.tab === tab) { this.shownKey = ''; this.refresh(); }
      return { id: c.id, label: displayId(p.idReport(), c.id) };
    } catch (e) {
      this.host.flash(e instanceof SiProjectError ? e.message : `Could not add the compound: ${e instanceof Error ? e.message : String(e)}`, 8000);
      return null;
    }
  }

  /** Put a Canvas structure on an existing compound page (its structure before, `was`, is replaced; one another program saved since is not). */
  async replaceFromCanvas(tab: Tab, compoundId: string, molfile: string, was?: string): Promise<boolean> {
    const p = tab.si;
    if (!p || !p.compounds.some((x) => x.id === compoundId)) return false;
    try {
      await this.saved(p);
      // (in the project's queue, as every change is, with the compound found again in its turn: one held from
      // before the wait may be about to be read again, after a failed change or Undo)
      const c = await this.change(p, 'Replace Structure', async (): Promise<SiCompound> => {
        const now = p.compounds.find((x) => x.id === compoundId);
        if (!now) throw new SiProjectError('The compound is no longer in the SI project, so its structure was not replaced.');
        await p.setStructure(now, molfile, was);
        return now;
      });
      this.forgetStructure(c, p);
      if (this.tab === tab) { this.shownKey = ''; this.refresh(); }
      return true;
    } catch (e) {
      // (its page shows the structure that is there now)
      if (e instanceof ChangedOutsideError) { this.forgetStructure(p.compounds.find((x) => x.id === compoundId), p); if (this.tab === tab) { this.shownKey = ''; this.refresh(); } }
      this.host.flash(e instanceof SiProjectError ? e.message : `Could not change the structure: ${e instanceof Error ? e.message : String(e)}`, 8000);
      return false;
    }
  }

  /** Open a compound's page when its tab next shows. */
  pickCompound(tab: Tab, compoundId: string): void {
    tab.sheetState = { pick: { kind: 'compound', id: compoundId } };
    if (this.tab === tab) this.refresh();
  }

  /** A compound's structure changed (or the folder was read again): read it again. */
  private forgetStructure(c?: SiCompound, p: SiProject | null = this.project): void {
    if (!p) return;
    const k = this.kept(p);
    k.stale = true;
    if (c) k.mols.delete(c.id); else { k.mols.clear(); k.reportData.clear(); k.reportMatches.clear(); this.forgetThumbs(p); }
  }

  /** What a compound's pages, the tree and the counts show: not the ignored ones, nor those of types that aren't listed. */
  private activeWarnings(c: SiCompound): SiWarning[] {
    const all = this.warnings.get(c.id);
    if (!all?.length) return [];
    const off = siTypesOff(this.project!.settings);
    return all.filter((w) => siShown(w, 'list', off) && !isDismissed(c, w));
  }
  /** The project's own, likewise. */
  private get activeProjectWarnings(): ProjectWarning[] {
    const p = this.project, all = this.projectWarningsNow;
    if (!p || !all.length) return [];
    const off = siTypesOff(p.settings);
    return all.filter((w) => siShown(w, 'list', off) && !siIgnored(p, { c: null, w }));
  }
  private dismissedWarnings(c: SiCompound): SiWarning[] { return (this.warnings.get(c.id) ?? []).filter((w) => isDismissed(c, w)); }
  private factsOf(c: SiCompound, p: SiProject | null = this.project): MolFacts | null {
    const mol = (p ? this.kept(p).mols : this.mols).get(c.id);
    return mol === undefined ? null : this.facts.get(mol) ?? null;
  }

  /** What is said of a warning in a list: its field first, where its words don't start with it. */
  private warningText(x: AnyWarning): string {
    const field = x.c ? this.fieldName(x.c, x.w.field) : '';
    return (field && x.w.field !== ID_KEY && !x.w.message.toLowerCase().startsWith(field.toLowerCase()) ? field + ': ' : '') + x.w.message;
  }

  /** The project's warnings for the shared lists and Review Warnings. */
  readonly warningsHost: WarningsHost = siWarnings({
    project: () => this.project,
    all: () => [...this.projectWarningsNow.map((w): AnyWarning => ({ c: null, w })), ...(this.project?.compounds ?? []).flatMap((c) => (this.warnings.get(c.id) ?? []).map((w): AnyWarning => ({ c, w })))],
    where: (x) => { const at = x.c ? { id: this.idOf(x.c), name: compoundName(x.c) || 'unnamed compound' } : this.placeOf(x.w); return [at.id, at.name].filter(Boolean).join(' '); },
    text: (x) => this.warningText(x),
    goTo: (x) => { if (x.c) this.openAt(x.c, x.w.field === ID_KEY ? '' : x.w.field); else this.placeOf(x.w).open?.(); },
    change: (label, f) => { const p = this.project; if (p) void this.act(() => f(p), true, undefined, undefined, label); },
    reason: async (text) => (await ask('Ignore Warning', [{ name: 'reason', label: 'Why is this OK? (saved with the project)', value: '', placeholder: 'e.g. rotamers: two signals for one carbon' }], { ok: 'Ignore', lines: [[text, '']] }))?.reason,
  }, { setOffEverywhere: (type, off) => this.host.warnings?.()?.setOffEverywhere(type, off), settings: () => this.host.warnings?.()?.settings(), review: () => this.host.warnings?.()?.review() });

  /** The person's dictionary, or which text checks are on, changed: the underlines again. */
  wordsChanged(): void { if (this.project) recheckAll(); }

  /** Settings ▸ Warnings changed which types are listed. */
  warningsChanged(): void {
    if (!this.project) return;
    setSiTypesOff(siTypesOff(this.project.settings));
    this.renderTree();
    this.paintWarnings();
    this.status();
    this.dashRedraw?.();
    if (this.pick.kind === 'warnings') { this.shownKey = JSON.stringify(this.pick); this.renderPage(); }
  }

  /** What the suggestions need of the page (si-suggestions.ts). */
  private readonly suggestionHost: SuggestionHost = {
    project: () => this.project,
    idOf: (c) => this.idOf(c),
    nameOf: (c) => compoundName(c) || 'unnamed compound',
    factsOf: (c) => this.factsOf(c),
    drawing: (c) => { const m = this.mols.get(c.id); return (m && this.host.pictureOf(m)) || ''; },
    lines: (x) => { const p = this.project; return p ? this.kept(p).lines.get(`${x.compound}/${x.field}/${x.part}`) : undefined; },
    decide: (list, label) => {
      const p = this.project!;
      return this.act(async () => {
        for (const { c, field, next } of list) {
          // (taken off meanwhile, or its field is)
          const had = valuesOf(c)[field];
          if (!p.compounds.includes(c) || !had || typeof had !== 'object' || Array.isArray(had)) continue;
          // (decided, typed or changed meanwhile: it stands)
          const value = next(had as Json);
          if (!value) continue;
          if (field !== 'hrms') { await p.setValue(c, field, value); continue; }
          if (partText(value.adduct).trim()) markAdductTyped(value);
          await p.setValue(c, field, withoutKnownFormula(this.factsOf(c, p), value));
          await this.saveFound(c, p);
        }
      }, true, list.length === 1 ? list[0].c : undefined, undefined, label);
    },
    open: (c, field) => this.openAt(c, field),
    undo: () => void this.undo(),
    redraw: () => { this.shownKey = ''; this.refresh(); },
    flash: (text) => this.host.flash(text),
  };
  private readonly suggestions = new SuggestionsPage(this.suggestionHost);

  /** Review ▸ Review Suggestions, at one of them when given. */
  private reviewSuggestions(at?: Place): void {
    if (this.pick.kind !== 'suggestions') this.suggestions.fresh();
    if (at) this.suggestions.show(at);
    if (this.pageCollapsed) this.setPageCollapsed(false);
    this.shownKey = '';
    this.go({ kind: 'suggestions' });
  }

  /** One warning: its text, Ignore and the other choices (or, ignored, why and Restore). `inField`: its field's name is above it already. */
  private warningLine(x: AnyWarning, inField = false): HTMLElement {
    const p = this.project!, { c, w } = x, host = this.warningsHost;
    const ignored = siIgnored(p, x);
    const line = el('div', `si-warn${ignored ? ' dismissed' : ''}`);
    line.innerHTML = svg('warn', 13);
    const text = el('span', 'si-warn-text', inField ? w.message : this.warningText(x));
    line.append(text);
    const item = () => [...host.items('list'), ...host.ignored()].find((y) => y.key === `${c?.id ?? ''}|${w.key}`);
    const button = (label: string, title: string, run: () => void, cls = 'si-link') => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.title = title;
      b.addEventListener('click', run);
      return b;
    };
    if (ignored) {
      const d = ((c ? c.data.dismissed : p.settings.dismissed_warnings) as Record<string, Json> | undefined)?.[w.key] ?? {};
      const why = partText(d.reason).trim();
      text.title = `Ignored${partText(d.by) ? ' by ' + partText(d.by) : ''}${partText(d.at) ? ' on ' + partText(d.at).slice(0, 10) : ''}${why ? ': ' + why : ''}`;
      if (why) line.append(el('span', 'si-warn-why', `(${why})`));
      if (!p.readOnly) line.append(button('Restore', 'Show this warning again', () => { const it = item(); if (it) host.restore([it]); }, 'si-link si-warn-do'));
      return line;
    }
    if (!p.readOnly) line.append(button('Ignore', 'Stop flagging this one until the data it is about changes (saved with the project)', () => { const it = item(); if (it) host.ignore([it]); }, 'si-link si-warn-do'));
    const more = button('⋯', 'More choices', () => {
      const it = item();
      if (it) warningMenu(more, host, it, () => { const had = line.nextElementSibling; if (had?.classList.contains('si-warn-about')) had.remove(); else line.after(el('p', 'si-warn-about', warningType(it.type)?.why ?? '')); });
    }, 'si-link si-warn-more');
    more.setAttribute('aria-label', 'More choices');
    more.setAttribute('aria-haspopup', 'menu');
    line.append(more);
    return line;
  }

  /** The warnings on the compound page shown, in place (typing in a field changes them without drawing the page again). */
  private paintWarnings(): void {
    const c = this.currentCompound();
    if (!c || this.pick.kind !== 'compound') return;
    const list = this.showDismissed ? [...this.activeWarnings(c), ...this.dismissedWarnings(c)] : this.activeWarnings(c);
    const boxes = new Map([...this.page.querySelectorAll<HTMLElement>('.si-fwarn[data-key]')].map((b) => [b.dataset.key!, b]));
    const byField = new Map<string, SiWarning[]>();
    for (const w of list) {
      const at = boxes.has(w.field) ? w.field : '';
      byField.set(at, [...(byField.get(at) ?? []), w]);
    }
    for (const [key, box] of boxes) {
      const here = byField.get(key) ?? [];
      box.replaceChildren(...here.map((w) => this.warningLine({ c, w }, key !== '')));
      box.hidden = !here.length;
    }
    const n = this.dismissedWarnings(c).length;
    const chip = this.page.querySelector<HTMLButtonElement>('.si-dismissed-chip');
    if (chip) {
      chip.hidden = !n;
      chip.textContent = `${n} ignored`;
      chip.setAttribute('aria-pressed', String(this.showDismissed));
      chip.classList.toggle('on', this.showDismissed);
    }
    const calc = this.page.querySelector<HTMLElement>('.si-calc');
    if (calc) this.paintHrms(c, calc);
  }

  /** How a field is named in a warning list ("ID" for the compound's ID). */
  private fieldName(c: SiCompound, key: string): string {
    if (key === ID_KEY) return 'ID';
    if (key === 'structure') return 'Structure';
    const e = fieldsOf(c).find((x) => x.key === key);
    const def = e ? fieldDef(e) : null;
    return (def?.label ?? key).replace(/ \(private, never printed\)$/, '');
  }

  /** Mentions in the boxes of a page that keeps its own (the title page, a scheme, an X-ray structure) as they are now. */
  private relabelPages(): void {
    for (const b of [...(this.front?.boxes ?? []), ...(this.schemePage?.boxes ?? [])]) b.relabel();
    this.xrayPage?.relabel();
  }

  private relabel(): void {
    for (const b of this.boxes) b.relabel();
    for (const t of this.tables) t.relabel();
    for (const f of this.figures) f.relabel();
    this.relabelPages();
    // the header's ID, name and completion count, in place (the fields being typed in stay as they are)
    this.headPaint?.();
  }

  /** Every save on its way to a project's folder (the shown page's editors' own too) has landed. */
  pendingOf(p: SiProject): Promise<void> {
    const mine: Promise<unknown>[] = p === this.project ? [...this.tables.map((t) => t.settled()), ...this.figures.map((f) => f.settled()), ...(this.front ? [this.front.settled()] : []), ...(this.attachPage ? [this.attachPage.settled()] : [])] : [];
    return Promise.all([this.kept(p).queue, ...mine]).then(() => {}, () => {});
  }

  /** Number the tables, figures and schemes again (after the page is drawn), and show mentions of them with their labels. */
  private async readLabels(): Promise<void> {
    const p = this.project;
    if (!p) return;
    // (asked for while they are being read: read once more after, so a page drawn meanwhile gets them)
    if (this.labelsRead) { this.labelsAgain = true; return; }
    this.labelsRead = true;
    try {
      await this.pendingOf(p);
      // (the project's files as they are now: while none has been written, moved or put back since the labels were read,
      // a page drawn again shows those and the whole project is not gone through again)
      const j = journalOf(p.folder);
      const stamp = j ? `${p.revision}:${j.changes}` : '';
      let got: Map<string, string>, byKind = this.kindLabels, autoByKind = this.kindAutoLabels;
      if (stamp && this.labelsFor === p && this.labelsStamp === stamp) { got = this.objLabels; } else {
        ({ labels: got, byKind, autoByKind } = await objectLabelSets(p));
        if (this.project !== p) return;
        this.labelsFor = p;
        this.labelsStamp = stamp;
      }
      if (this.project !== p) return;
      this.objLabels = got;
      this.kindLabels = byKind;
      this.kindAutoLabels = autoByKind;
      for (const b of this.boxes) { b.relabel(); b.refreshObjects(); }
      this.relabelPages();
      for (const t of this.tables) { t.relabel(); const k = labelKey('table', t.id); t.setTitle(byKind.get(k) ?? '', autoByKind.get(k) ?? ''); }
      for (const f of this.figures) { f.relabel(); const k = labelKey('figure', f.id); f.setTitle(byKind.get(k) ?? '', autoByKind.get(k) ?? ''); }
    } catch { /* (the kinds' names show instead) */ } finally {
      this.labelsRead = false;
      if (this.labelsAgain) { this.labelsAgain = false; void this.readLabels(); }
    }
  }
  /** A table's or figure's Label was saved: its heading, the numbers of the others, mentions of them and the project's warnings follow it. */
  private labelTyped(p: SiProject): void {
    this.kept(p).stale = true;
    if (this.project !== p) return;
    void this.readLabels();
    this.projectChecksSoon(p);
  }
  /** The project the labels in objLabels are of, and the state of its files then ('' when it keeps no history to tell by). */
  private labelsFor: SiProject | null = null;
  private labelsStamp = '';
  private labelsAgain = false;

  private idOf(c: SiCompound): string { return this.report ? displayId(this.report, c.id) : 'ID?'; }

  /** How a link shows in text: a compound by its ID; citations by their numbers in the project's list. */
  private label = (ref: string): string => {
    const p = this.project;
    if (!p) return '?';
    if (ref.startsWith(MENTION)) {
      const id = ref.slice(MENTION.length);
      const c = p.compounds.find((x) => x.id === id);
      if (c) return this.idOf(c);
      // a table's, figure's or scheme's label, as the compiled SI numbers them
      const kind = OBJECT_WORDS[id.slice(0, 2)];
      if (kind) return this.objLabels.get(id) ?? kind;
      return id.startsWith('c-') ? '(deleted compound)' : id;
    }
    if (ref.startsWith(CITE)) {
      const ids = ref.slice(CITE.length).split(',');
      return '[' + ids.map((id) => { const i = p.references.findIndex((r) => r.id === id); return i >= 0 ? String(i + 1) : '?'; }).join(',') + ']';
    }
    return '▣';
  };

  private mentionable = (): { id: string; label: string; text: string }[] => {
    const p = this.project;
    if (!p) return [];
    const objects = [...this.objLabels].filter(([id]) => OBJECT_WORDS[id.slice(0, 2)]).map(([id, label]) => ({ id, label, text: OBJECT_WORDS[id.slice(0, 2)].toLowerCase() }));
    return [...p.compounds.map((c) => ({ id: c.id, label: this.idOf(c), text: compoundName(c) })), ...objects];
  };

  private status(): void {
    const p = this.project;
    if (!p) return;
    const flags = p.allFlags().filter((x) => !x.resolved && x.isFlag).length;
    const warns = p.compounds.reduce((n, c) => n + this.activeWarnings(c).length, 0) + this.activeProjectWarnings.length;
    const s = this.currentSection();
    let lead = p.title;
    if (s?.type === 'data') {
      const cs = compoundsOf(s);
      const done = cs.filter((c) => { const k = p.completion(c); return k.filled === k.total; }).length;
      lead = `${s.name}: ${done} of ${cs.length} compound${cs.length === 1 ? '' : 's'} complete`;
    }
    const review = this.review?.counts(p)?.all;
    const bits = [lead, ...(review?.[0] ? [`${review[0]} conflict${review[0] === 1 ? '' : 's'} to review`] : []), ...(review?.[1] ? [`${review[1]} new update${review[1] === 1 ? '' : 's'}`] : []), `${flags} flag${flags === 1 ? '' : 's'}`, `${warns} warning${warns === 1 ? '' : 's'}`, ...(p.readOnly ? ['Open read-only'] : [])];
    this.host.hint(bits.join(' · '));
    this.host.warnings?.()?.changed();
  }

  private currentSection(): SiSection | null {
    const p = this.project;
    if (!p) return null;
    const pick = this.pick;
    try {
      if (pick.kind === 'section') return p.section(pick.id);
      if (pick.kind === 'compound') return p.section(p.compound(pick.id).sectionId);
      if (pick.kind === 'scheme') return p.section(p.scheme(pick.id).sectionId);
      if (pick.kind === 'spectra') return p.section(pick.section);
    } catch { /* gone */ }
    return null;
  }

  private currentCompound(): SiCompound | null {
    const p = this.project, pick = this.pick;
    if (!p || pick.kind !== 'compound') return null;
    return p.compounds.find((c) => c.id === pick.id) ?? null;
  }

  private go(pick: Pick): void {
    // (a page whose editors save by themselves: a table's or figure's label, the cover, a scheme, an X-ray structure)
    if (this.project && (this.tables.length || this.figures.length || this.front || this.schemePage || this.xrayPage || this.attachPage || this.msPage)) this.kept(this.project).stale = true;
    void this.commitAll(false);
    this.pick = pick;
    this.refresh();
    // (the preview may have folded itself away on this page)
    this.fontState();
  }

  // ---------------------------------------------------------------- the tree

  private renderTree(): void {
    const p = this.project!;
    const pick = this.pick;
    const pickKey = JSON.stringify(pick);
    // what each row shows (the rows are only made again when one of them changed)
    interface RowSpec { depth: number; icon: string; text: string; sel: Pick; title?: string; cls?: string; cid?: string; /** Conflicts and new updates on its page (shared projects). */ news?: [number, number] }
    const specs: RowSpec[] = [];
    const row = (depth: number, icon: string, text: string, sel: Pick, more: Partial<RowSpec> = {}): void => { specs.push({ depth, icon, text, sel, ...more }); };
    row(0, svg('si', 16), p.title, { kind: 'project' }, { cls: 'si-root' });
    row(1, svg('grid', 15), 'Dashboard', { kind: 'dashboard' }, { title: 'How far along the project is, and every compound’s data at a glance' });
    // (the compounds with an open flag, worked out once: not once for each row)
    const flagInside = new Set<string>();
    for (const [place, list] of p.openFlagsByPlace()) { const slash = place.indexOf('/'); if (slash > 0 && list.some((x) => x.isFlag)) flagInside.add(place.slice(0, slash)); }
    const compoundRow = (c: SiCompound, depth: number): void => {
      const k = p.completion(c);
      // (SI Assistant's flags and the ones left in the Live Preview)
      const flagged = pageFlagKeys(c).length > 0 || flagInside.has(c.id);
      const active = this.activeWarnings(c);
      const tip = active.map((w) => w.message).join('\n').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      const icon = flagged ? `<span class="si-st flag" title="Flagged for checking">${svg('flag')}</span>` : active.length ? `<span class="si-st warn" title="${tip}">${svg('warn')}</span>`
        : k.filled === k.total ? `<span class="si-st ok" title="Every required field is filled in">${svg('check')}</span>` : `<span class="si-st" title="Missing: ${k.missing.join(', ').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">${svg('open')}</span>`;
      row(depth, icon, compoundName(c) || 'unnamed compound', { kind: 'compound', id: c.id }, { cid: this.idOf(c) });
      for (const x of p.anchored.get(c.id) ?? []) row(depth + 1, svg('xray', 15), x.name, { kind: 'section', id: x.id }, { title: 'An X-ray structure printed under this compound. Crystal Structure ▸ Under the Compound makes it a section of its own.' });
    };
    const walk = (list: SiSection[], depth: number): void => {
      for (const s of list) {
        const icon = svg(s.type === 'data' ? 'flask' : s.type === 'spectra' ? 'spectrum' : s.type === 'xray' ? 'xray' : 'page', 15);
        row(depth, icon, s.name, { kind: 'section', id: s.id }, { title: `${TYPE_LABELS[s.type] ?? s.type} section` });
        if (s.type === 'data') {
          for (const it of s.items) {
            if (it.kind === 'scheme') {
              row(depth + 1, svg('scheme'), String(it.data.name || 'Scheme'), { kind: 'scheme', id: it.id }, { title: 'A scheme page: its reaction scheme, and its compounds under it', cls: 'si-scheme' });
              for (const c of it.children) compoundRow(c, depth + 2);
            } else compoundRow(it, depth + 1);
          }
        }
        if (s.type === 'spectra') {
          // each compound with spectra: its spectra page
          for (const c of p.compounds) {
            if (!spectrumItems(c).some(([, i]) => i.file)) continue;
            row(depth + 1, svg('spectrum', 13), compoundName(c) || 'unnamed compound', { kind: 'spectra', id: c.id, section: s.id }, { cid: this.idOf(c), title: 'This compound’s spectra as they print: drag the structure box, and set this spectrum’s own settings' });
          }
        }
        walk(s.children, depth + 1);
      }
    };
    walk(p.top, 1);
    this.msWarm(p);
    const msProblems = (() => { const r = this.msState(p).result; return r ? problemsOf(r).length : 0; })();
    row(1, svg('check', 15), `Manuscript Check${msProblems ? ` (${msProblems})` : ''}`, { kind: 'manuscript' }, { cls: msProblems > 0 ? 'si-has-warn' : '', title: 'Compare the manuscript (PDF, Word or a Chemweave document) and its ChemDraw files with the SI' });
    row(1, svg('refs', 15), `References (${p.references.length})`, { kind: 'references' });
    const total = p.compounds.reduce((n, c) => n + this.activeWarnings(c).length, 0) + this.activeProjectWarnings.length;
    row(1, svg('warn', 15), `Warnings (${total})`, { kind: 'warnings' }, { cls: total > 0 ? 'si-has-warn' : '', title: 'Every automatic warning in the project, by compound' });
    // (listed while there are some, and while its page shows)
    const unsure = suggestionsOf(p).length;
    if (unsure || this.pick.kind === 'suggestions') row(1, svg('ask', 15), `Suggestions (${unsure})`, { kind: 'suggestions' }, { cls: unsure ? 'si-has-warn' : '', title: 'Values that were read but aren’t certain: accept, reject or edit each, with the original lines' });

    // (the SI's own pages in order, for scrolling from one to the next on the SI page)
    this.pageOrder = specs.filter((x) => ['project', 'section', 'scheme', 'compound', 'spectra'].includes(x.sel.kind))
      .map((x) => ({ sel: x.sel, key: JSON.stringify(x.sel), label: x.sel.kind === 'project' ? 'the cover page' : `${x.sel.kind === 'spectra' ? 'spectra of ' : ''}${x.cid !== undefined ? `${x.cid} ${x.text}` : x.text}` }));
    // sections and scheme pages with rows under them fold (▸) and unfold (▾); the row picked is never hidden
    const shut = this.collapsedOf(p);
    const keyOf = (x: RowSpec): string => JSON.stringify(x.sel);
    const kids = specs.map((x, i) => i > 0 && (x.sel.kind === 'section' || x.sel.kind === 'scheme') && (specs[i + 1]?.depth ?? 0) > x.depth);
    const at = specs.findIndex((x) => keyOf(x) === pickKey);
    for (let i = at - 1, d = specs[at]?.depth ?? 0; i > 0 && d > 1; i--) if (specs[i].depth < d) { d = specs[i].depth; if (shut.delete(keyOf(specs[i]))) this.saveCollapsed(); }
    const shown: (RowSpec & { tw: '' | 'open' | 'shut' | 'leaf' })[] = [];
    for (let i = 0, hideBelow = Infinity; i < specs.length; i++) {
      const x = specs[i];
      if (x.depth > hideBelow) continue;
      hideBelow = Infinity;
      const closed = kids[i] && shut.has(keyOf(x));
      if (closed) hideBelow = x.depth;
      shown.push({ ...x, tw: i === 0 ? '' : kids[i] ? (closed ? 'shut' : 'open') : 'leaf' });
    }

    const news = this.review?.counts(p);
    if (news) {
      // (what a folded row hides is counted on it)
      const seen = new Set<string>(), of = (x: RowSpec): [number, number] => { const o = x.sel.kind === 'project' ? '' : ['section', 'scheme', 'compound'].includes(x.sel.kind) && 'id' in x.sel ? x.sel.id : null; if (o === null || seen.has(o)) return [0, 0]; seen.add(o); return news.of(o); };
      let at = -1;
      for (const x of specs) { if (shown[at + 1] && shown[at + 1].sel === x.sel) { at++; shown[at].news = [0, 0]; } const n = of(x), t = shown[at].news!; t[0] += n[0]; t[1] += n[1]; }
    }
    const mark = (r: HTMLElement): void => {
      const on = r.dataset.sel === pickKey;
      r.classList.toggle('on', on);
      r.setAttribute('aria-selected', String(on));
      r.tabIndex = on ? 0 : -1;
    };
    const sig = JSON.stringify([p.readOnly, shown]);
    if (this.treeFor === p && this.treeSig === sig && this.tree.childElementCount === shown.length) {
      // nothing but the pick changed: the rows stay (and the keys stay on the row they were on)
      for (const r of this.tree.children) mark(r as HTMLElement);
      return;
    }
    const hadKeys = this.tree.contains(document.activeElement);
    const rows = shown.map((x) => {
      const r = el('div', 'si-row');
      r.setAttribute('role', 'treeitem');
      r.style.paddingLeft = `${x.depth ? 6 + (x.depth - 1) * 14 : 6}px`;
      r.innerHTML = x.icon;
      if (x.tw) {
        const tw = el('span', 'si-tw');
        if (x.tw !== 'leaf') {
          tw.innerHTML = x.tw === 'open' ? CHEVRON_OPEN : CHEVRON_SHUT;
          tw.title = x.tw === 'open' ? 'Collapse' : 'Expand';
          r.setAttribute('aria-expanded', String(x.tw === 'open'));
          // (the arrow folds or unfolds the row without picking it, as in a file list)
          tw.addEventListener('click', (e) => { e.stopPropagation(); this.fold(x.sel, x.tw === 'open'); });
          r.addEventListener('dblclick', (e) => { if (!(e.target as HTMLElement).closest('.si-tw')) this.fold(x.sel, x.tw === 'open'); });
        }
        r.prepend(tw);
      }
      const t = el('span', 'si-row-text');
      if (x.cid !== undefined) t.append(el('b', 'si-cid', x.cid), document.createTextNode(' ' + x.text)); else t.textContent = x.text;
      r.append(t);
      const [n, m] = x.news ?? [0, 0];
      if (n) { const d = el('span', 'si-news conflict', String(n)); d.title = `${n} conflict${n === 1 ? '' : 's'} to review`; r.append(d); }
      if (m) { const d = el('span', 'si-news', String(m)); d.title = `${m} new update${m === 1 ? '' : 's'} from others`; r.append(d); }
      if (x.title) r.title = x.title;
      if (x.cls) r.classList.add(x.cls);
      r.dataset.sel = JSON.stringify(x.sel);
      mark(r);
      const sel = x.sel;
      r.addEventListener('click', () => this.go(sel));
      if (sel.kind === 'section' || sel.kind === 'compound' || sel.kind === 'scheme') this.treeRowActions(r, sel);
      return r;
    });
    this.tree.replaceChildren(...rows);
    this.treeFor = p;
    this.treeSig = sig;
    // (the row that had the keys was made again: they go to the row picked, so the next key still works)
    if (hadKeys) this.tree.querySelector<HTMLElement>('.si-row.on')?.focus({ preventScroll: true });
  }
  /** Fold (or unfold) a section's or scheme page's row in the tree. */
  private fold(sel: Pick, shut: boolean): void {
    const p = this.project;
    if (!p) return;
    const set = this.collapsedOf(p);
    const k = JSON.stringify(sel);
    if (shut) set.add(k); else set.delete(k);
    this.saveCollapsed();
    this.renderTree();
  }

  /** Fold every section and scheme page (Collapse All), or unfold them all (Expand All). */
  private foldAll(shut: boolean): void {
    const p = this.project;
    if (!p) return;
    const set = this.collapsedOf(p);
    set.clear();
    if (shut) {
      const add = (list: SiSection[]): void => {
        for (const s of list) {
          set.add(JSON.stringify({ kind: 'section', id: s.id }));
          if (s.type === 'data') for (const it of s.items) if (it.kind === 'scheme') set.add(JSON.stringify({ kind: 'scheme', id: it.id }));
          add(s.children);
        }
      };
      add(p.top);
    }
    this.saveCollapsed();
    this.renderTree();
  }

  /** The rows folded in each project's tree (by its folder), remembered on this computer. */
  private collapsed: Map<string, Set<string>> | null = null;
  private collapsedOf(p: SiProject): Set<string> {
    if (!this.collapsed) {
      this.collapsed = new Map();
      try {
        const saved = JSON.parse(localStorage.getItem('si.treeCollapsed') ?? '{}') as Record<string, unknown>;
        for (const [k, v] of Object.entries(saved)) if (Array.isArray(v)) this.collapsed.set(k, new Set(v.filter((x): x is string => typeof x === 'string')));
      } catch { /* (none kept) */ }
    }
    let set = this.collapsed.get(p.key);
    if (!set) { set = new Set(); this.collapsed.set(p.key, set); }
    return set;
  }
  private saveCollapsed(): void {
    if (!this.collapsed) return;
    try { localStorage.setItem('si.treeCollapsed', JSON.stringify(Object.fromEntries([...this.collapsed].filter(([, v]) => v.size).map(([k, v]) => [k, [...v]])))); } catch { /* (not kept) */ }
  }

  /** The page drawn last (the live preview opened by hand stays open only on it). */
  private lastPick = '';
  /** The project that page belonged to (two tabs can both show their cover page: the same pick of two projects). */
  private lastPickProject: SiProject | null = null;

  /** The tree as last drawn: its project, and what its rows showed. */
  private treeFor: SiProject | null = null;
  private treeSig = '';

  // ---------------------------------------------------------------- pages

  private renderPage(): void {
    // (the same page of another project, after a switch of tabs, is not the page drawn again: key0 stays empty then)
    const key0 = this.lastPickProject === this.project ? this.lastPick : '';
    this.lastPick = JSON.stringify(this.pick);
    this.lastPickProject = this.project;
    // (a contextual tab open before stays open when the page drawn again has it)
    const keep = this.ribbon.querySelector<HTMLElement>('[data-si-tab][aria-selected="true"]')?.dataset.siTab ?? '';
    void this.commitAll(false);
    this.drawn++;
    this.flushers = [];
    this.headPaint = null;
    for (const t of this.tables) t.dispose();
    for (const f of this.figures) f.dispose();
    // (their typing was saved by commitAll above)
    for (const b of this.boxes) b.dispose();
    this.boxes = [];
    this.tables = [];
    this.figures = [];
    this.tableChosen(null);
    this.figureChosen(null);
    this.xrayShown(null);
    const attachWas = this.attachPage;
    this.attachShown(null);
    this.schemeShown(null);
    this.spectraShown(null);
    const frontWas = this.front;
    this.front = null;
    // (its spacing boxes, on the ribbon, go with it)
    this.ribbon.querySelector<HTMLElement>('[data-si-cover-spacing]')?.replaceChildren();
    this.coverShown(keep === 'cover' && this.pick.kind === 'project');
    // (the reference list's Edit and Delete act on the reference picked on the References page)
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-si="ref-edit"], [data-si="ref-delete"]')) b.disabled = this.pick.kind !== 'references';
    this.msShown(null);
    this.dashRedraw = null;
    const p = this.project!;
    const pick = this.pick;
    const out = el('div', 'si-sheet');
    if (p.warnings.length && pick.kind === 'project') {
      const w = el('div', 'si-warnings');
      for (const m of p.warnings) w.append(el('p', '', m));
      out.append(w);
    }
    if (pick.kind === 'compound') {
      const c = this.currentCompound();
      if (c) this.compoundPage(out, c);
      else this.pick = { kind: 'project' };
    } else if (pick.kind === 'section') {
      try { this.sectionPage(out, p.section(pick.id)); } catch { this.pick = { kind: 'project' }; }
    } else if (pick.kind === 'scheme') {
      try { this.schemeCard(out, p.scheme(pick.id)); } catch { this.pick = { kind: 'project' }; }
    } else if (pick.kind === 'spectra') {
      const c = p.compounds.find((x) => x.id === pick.id);
      if (c) this.spectraCompoundPage(out, c, pick.section); else this.pick = { kind: 'project' };
    } else if (pick.kind === 'references') this.referencesPage(out);
    else if (pick.kind === 'manuscript') this.manuscriptPage(out);
    else if (pick.kind === 'warnings') this.warningsPage(out);
    else if (pick.kind === 'suggestions') this.suggestions.draw(out);
    else if (pick.kind === 'dashboard') this.dashboardPage(out);
    if (this.pick.kind === 'project') this.projectPage(out);
    this.dashShown();
    this.lockFields(out);
    // (a project open read-only: every box on its page can be read and copied, none typed in; the
    // class keeps text boxes still being read locked once their text comes: si-rich.ts)
    if (!p.readOnly) this.readOnlyWatch?.disconnect();
    if (p.readOnly) {
      out.classList.add('si-read-only');
      this.lockAll(out);
      this.watchReadOnly();
    }
    this.mentionTip.hide();
    // (a page drawn again after a change made in one of its boxes (Tab out of an ID, a tick): the box the keys had moved on to keeps them, and
    // what was typed in it meanwhile; never a button, which a second key press (Enter on a ✕) would take again for the next row)
    const was = document.activeElement;
    const wasKey = was instanceof HTMLElement && this.page.contains(was) && /^(INPUT|SELECT|TEXTAREA)$/.test(was.tagName) ? [...focusKeys(this.page)].find(([, e]) => e === was)?.[0] ?? '' : '';
    const wasText = was instanceof HTMLInputElement || was instanceof HTMLTextAreaElement ? { value: was.value, from: was.selectionStart, to: was.selectionEnd } : null;
    this.page.replaceChildren(out);
    // (another page starts at its top)
    if (key0 !== JSON.stringify(this.pick)) this.page.scrollTop = 0;
    // (what is drawn, when the page chosen was gone)
    this.lastPick = JSON.stringify(this.pick);
    for (const x of out.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) this.drawnAs.set(x, x.value);
    if (wasKey && key0 === JSON.stringify(this.pick)) {
      // (an author's row can be another by now: what is typed in it, and the keys, go with the author)
      const inRow = was && frontWas && this.front ? frontWas.boxNow(this.front, was) : undefined, back = inRow === undefined ? focusKeys(this.page).get(wasKey) : inRow;
      if (back && !(back as HTMLInputElement).disabled) {
        back.focus({ preventScroll: true });
        if ((back instanceof HTMLInputElement && (back.type === 'text' || back.type === 'search')) || back instanceof HTMLTextAreaElement) {
          try {
            // (characters typed before the page was drawn again are not lost)
            // (not in the box whose save just failed, with the text that failed: it shows what is saved, rather than saving the same text again and again)
            const failedHere = this.redrawFailed?.input === was && this.redrawFailed.value === wasText?.value || (!!was && !!wasText && !!(frontWas?.wasRefused(was, wasText.value) || attachWas?.wasRefused(was, wasText.value) || refusalsOf(p).isRefused(was)));
            // (nor in one only clicked in: it shows what is saved now, which another program or person may have changed)
            const isTyped = !!was && this.drawnAs.get(was) !== wasText?.value;
            if (wasText && isTyped && back.value !== wasText.value && !failedHere) { const field = (was as HTMLElement).dataset.siTyped; if (field) markField(back, field); back.value = wasText.value; back.dispatchEvent(new Event('input', { bubbles: true })); }
            // (the caret where it was in the same text, else at its end)
            const at = wasText && wasText.value === back.value && wasText.from !== null && wasText.to !== null ? [wasText.from, wasText.to] : [back.value.length, back.value.length];
            back.setSelectionRange(at[0], at[1]);
          } catch { /* (no caret in this kind of box) */ }
        }
      }
    }
    if (keep && this.ribbon.querySelector<HTMLElement>(`[data-si-tab="${keep}"]`)?.hidden === false) this.showRibbonTab(keep);
    // (the Manuscript Check tab comes forward when its page is first shown: its commands are the page's only ones)
    if (this.pick.kind === 'manuscript' && this.lastPageKind !== 'manuscript') this.showRibbonTab('ms');
    if (key0 !== JSON.stringify(this.pick)) this.liveAsked = false;
    this.liveIdle();
    this.lastPageKind = this.pick.kind;
    // (after what was being typed is put back in its box: it was typed before)
    p.outsideShown();
    void this.readLabels();
    // (what could not be saved on the page that was here)
    this.kept(p).typed.look();
  }

  private projectPage(out: HTMLElement): void {
    const p = this.project!;
    const tab = this.tab;
    const card = el('div', 'si-card');
    card.append(el('h2', 'si-title', p.title));
    // the file on a line of its own (a long path), then the project's facts on one line between separators
    const file = el('div', 'si-facts-file');
    file.append(el('span', 'si-facts-name', 'File'), el('span', 'si-facts-path', p.file ?? p.fileName ?? (p.readOnly ? 'Open read-only' : 'Not saved yet')));
    card.append(file);
    const rows: [string, string][] = [
      ['Journal style', String(p.settings.journal_style ?? 'ACS')],
      ['Sections', String(p.sections.length)],
      ['Compounds', String(p.compounds.length)],
      ['References', String(p.references.length)],
    ];
    if (p.savedBy) rows.push(['Last saved by', `version ${p.savedBy}`]);
    const t = el('div', 'si-facts');
    for (const [a, b] of rows) { const f = el('span', 'si-fact'); f.append(el('span', 'si-facts-name', a), ' ', el('span', 'si-facts-value', b)); t.append(f); }
    card.append(t);
    if (!p.sections.length) card.append(el('p', 'muted', 'No sections yet: New Section makes one (a Data section holds compounds).'));
    out.append(card);
    const front = new SiFrontPage({
      project: p,
      flash: (m, ms) => this.host.flash(m, ms),
      label: this.label,
      mentionable: this.mentionable,
      // (the title is saved after a pause: by then another tab may be shown, so the tab renamed is this
      // page's own, and the tree is drawn again only while this project is still the one shown)
      titleChanged: () => {
        if (tab && tab.si === p) { tab.name = p.title; this.host.changed(); }
        if (this.project === p) this.renderTree();
      },
      redraw: () => { this.shownKey = ''; this.refresh(); },
      whose: (e, box) => this.whoseBox(p, e, box),
      saveTyped: this.kept(p).typed.save,
      saved: () => { this.sayLeftUndone(p); if (p.tookOutside()) this.showOutside(p); },
    });
    this.front = front;
    out.append(front.el);
    // the Cover Page tab: its spacing boxes, shown while the cover page is being edited
    this.ribbon.querySelector<HTMLElement>('[data-si-cover-spacing]')?.replaceChildren(front.coverSpacing);
    const cover = front.el.querySelector<HTMLElement>('.si-front-cover');
    const into = (e: Event): void => {
      if (this.front !== front) return;
      // (shown, not brought forward: Home's formatting stays at hand for the extra text, and Insert after Insert ▸ Author)
      this.coverShown(!!cover && cover.contains(e.target as Node));
    };
    out.addEventListener('focusin', into);
    out.addEventListener('pointerdown', into);
    // (a read-only project's cover page: its buttons too (move, remove), as its boxes (renderPage))
    if (p.readOnly) for (const x of front.el.querySelectorAll<HTMLButtonElement>('button')) x.disabled = true;
  }

  /** The front matter page shown (Insert ▸ Author and Author Note add to it). */
  private front: SiFrontPage | null = null;

  /** The reference picked on the References page (the References tab's Edit and Delete act on it). */
  private refPicked = '';

  private manuscriptPage(out: HTMLElement): void {
    const p = this.project!;
    const page = new SiManuscriptPage({
      project: p,
      flash: (m, ms) => this.host.flash(m, ms),
      pickFiles: (l, x) => this.host.pickFiles(l, x),
      openDocuments: () => this.host.openDocuments(),
      smiles: (m) => this.host.smiles(m),
      facts: (m) => this.host.siFacts(m),
      act: async (label, f) => {
        try {
          await this.commitAll();
          await this.change(p, label, f);   // (in the project's queue, as one step of Undo)
        } catch (e) {
          this.host.flash(e instanceof SiProjectError ? e.message : `Could not save the change: ${e instanceof Error ? e.message : String(e)}`, 8000);
        }
        this.refresh();
      },
      openAt: (c, field) => this.openAt(c, field),
      resultChanged: () => { if (this.project === p) { this.renderTree(); if (this.pick.kind === 'warnings') { this.shownKey = ''; this.refresh(); } } },
    }, this.msState(p));
    out.append(page.el);
    this.msShown(page);
  }

  private referencesPage(out: HTMLElement): void {
    const p = this.project!;
    const card = el('div', 'si-card');
    const h = el('h2', 'si-title', 'References');
    addInfo(h, 'The project’s references (references.json). Only cited references are printed, numbered in order of first citation using the journal style. Use the References tab to add references by DOI, manually, from a BibTeX or RIS file, or from My Library; double-click a reference to edit it.');
    card.append(h);
    const list = el('div', 'si-refs');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'References');
    const rows: HTMLElement[] = [];
    p.references.forEach((r, i) => {
      const id = String(r.id);
      const row = el('div', 'si-ref-row');
      row.setAttribute('role', 'option');
      row.tabIndex = 0;
      row.dataset.ref = id;
      const authors = Array.isArray(r.authors) ? (r.authors as string[]).map((a) => authorShown(String(a))).join('; ') : '';
      const text = el('div', 'si-ref-text', [authors, r.title, [r.journal, r.year, r.volume, r.pages].filter(Boolean).join(', '), r.doi ? `DOI: ${r.doi}` : ''].map((x) => String(x ?? '').trim().replace(/\.$/, '')).filter(Boolean).join('. '));
      const uses = el('div', 'si-ref-uses muted', '');
      row.append(el('span', 'si-ref-n', String(i + 1)), text, uses);
      const pick = (): void => { this.refPicked = id; for (const x of rows) x.setAttribute('aria-selected', String(x === row)); };
      row.addEventListener('mousedown', pick);
      row.addEventListener('focus', pick);
      row.addEventListener('dblclick', () => void this.run('ref-edit'));
      row.setAttribute('aria-selected', String(id === this.refPicked));
      rows.push(row);
      list.append(row);
    });
    if (!p.references.length) {
      // (how to add one is behind an "i", not a line of its own)
      const none = el('p', 'muted si-note', 'No references.');
      addInfo(none, 'Use References ▸ Add by DOI, or From My Library, to add one.');
      card.append(none);
    }
    card.append(list);
    out.append(card);
    void p.referenceUses().then((uses) => {
      for (const row of rows) {
        const u = uses.get(row.dataset.ref!);
        const where = [...(u?.compounds ?? []).map((cid) => { const c = p.compounds.find((x) => x.id === cid); return c ? this.idOf(c) : '??'; }), ...(u?.texts ?? [])];
        row.querySelector<HTMLElement>('.si-ref-uses')!.textContent = where.length ? `Cited in ${where.join(', ')}` : 'Not cited: not printed';
      }
    });
  }

  /** A reference of references.json as the reference windows have it, and back. */
  private static refOf(r: Json): Reference { return cleanRef(r as Partial<Record<keyof Reference, unknown>>); }
  private static refJson(r: Reference): Json {
    // (text typed over the automatic one is kept in a key of its own; SI Assistant reads past it)
    return { id: r.id, type: r.type, authors: [...r.authors], title: r.title, journal: r.journal, year: r.year, volume: r.volume, issue: r.issue, pages: r.pages, doi: r.doi, url: r.url, publisher: r.publisher, note: r.note, ...(r.typed ? { typed: r.typed } : {}) };
  }

  /** The References tab's commands. */
  private async references(cmd: string): Promise<void> {
    const p = this.project!;
    const taken = new Set(p.references.map((r) => String(r.id)));
    const add = async (refs: Reference[]): Promise<void> => {
      let added = 0, done = false;
      await this.act(async () => {
        for (const r of refs) { const n = p.references.length; this.refPicked = await p.addReference({ ...SiMode.refJson(r), id: undefined }); if (p.references.length > n) added++; }
        done = true;
      });
      if (!done) return;   // (act said why)
      const same = refs.length - added;
      this.host.flash(`${added ? `Added ${added} reference${added === 1 ? '' : 's'}` : 'Nothing new was added'}${same ? `; ${same} ${same === 1 ? 'was' : 'were'} on the list already (same DOI)` : ''}.`);
    };
    if (cmd === 'ref-doi') {
      const got = await ask('Add by DOI', [{ name: 'doi', label: 'DOI', value: '', placeholder: '10.1000/xyz123, or one per line', type: 'textarea' }], { ok: 'Add', note: 'Each is filled in from Crossref (needs the internet). Check them on the list after.' });
      const dois = splitDois(got?.doi ?? '');
      if (!dois.length) return;
      this.host.flash(`Looking up ${dois.length === 1 ? 'the DOI' : `${dois.length} DOIs`} on Crossref…`, 15000);
      const found: Reference[] = [];
      const failed: string[] = [];
      for (const d of dois) { try { found.push(await fetchDoi(d)); } catch (e) { failed.push(`${d} (${e instanceof Error ? e.message : String(e)})`); } }
      // (the tab of another project by now: nothing is added to that one, or put in its queue and Undo history)
      if (this.project !== p) { this.host.flash('Another project is showing now, so the references were not added. Run Add by DOI again in the project they were for.', 6000); return; }
      if (found.length) await add(found);
      if (failed.length) this.host.flash(`Could not look up ${failed.join('; ')}. Add ${failed.length === 1 ? 'it' : 'them'} manually with Add Reference.`, 8000);
    } else if (cmd === 'ref-new') {
      const r = await editReference(blankRef('article', newRefId(taken)), 'Add Reference', 'acs', (doi) => fetchDoi(doi));
      if (r) await add([r]);
    } else if (cmd === 'ref-import') {
      const [f] = await this.host.pickFiles('References (BibTeX, RIS or text)', ['bib', 'ris', 'txt']);
      if (!f) return;
      const refs = parseReferenceText(new TextDecoder().decode(f.bytes));
      if (!refs.length) { this.host.flash(`No references were found in ${f.name}.`); return; }
      await add(refs);
    } else {
      const r = p.reference(this.refPicked);
      if (!r) { this.host.flash('Click a reference on the list first.'); return; }
      if (cmd === 'ref-edit') {
        const got = await editReference(SiMode.refOf(r), 'Edit Reference', 'acs', (doi) => fetchDoi(doi));
        if (got) await this.act(() => p.updateReference({ ...SiMode.refJson(got), id: r.id }));
      } else if (cmd === 'ref-delete') {
        const uses = (await p.referenceUses()).get(String(r.id));
        const n = (uses?.compounds.length ?? 0) + (uses?.texts.length ?? 0);
        const go = await askChoice('Delete Reference', n ? `It is cited in ${n} place${n === 1 ? '' : 's'}. The citations stay in the text and are flagged (Warnings) until you cite another or add it back.` : 'It is not cited anywhere.', [{ value: 'go', label: 'Delete', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
        if (go === 'go') { await this.act(() => p.deleteReference(String(r.id))); this.refPicked = ''; }
      }
    }
  }

  private sectionPage(out: HTMLElement, s: SiSection): void {
    const p = this.project!;
    const card = el('div', 'si-card');
    const h = el('div', 'si-head-row');
    const name = el('input', 'si-name-input');
    name.value = s.name;
    name.setAttribute('aria-label', 'Section name');
    this.bind(name, () => void this.act(() => p.renameSection(s.id, name.value)), false);
    h.append(name, el('span', 'si-chip', `${TYPE_LABELS[s.type] ?? s.type} section`));
    card.append(h);
    out.append(card);
    if (s.type === 'data') {
      // (one tab of the section shown at a time, the page as tall as it needs)
      const tab = this.pageTabs(out, s.id, [['dashboard', 'Dashboard'], ['ids', 'ID Table'], ['fields', 'Default Fields'], ['gps', 'General Procedures']]);
      if (tab === 'ids') this.idTablePanel(out, [s]);
      else if (tab === 'fields') this.fieldsPanel(out, s);
      else if (tab === 'gps') this.gpCard(out, s);
      else this.dashboardCard(out, s);
    } else if (s.type === 'text') this.textCard(out, s); else if (s.type === 'spectra') this.spectraCard(out, s);
    else if (s.type === 'xray') this.xrayCard(out, s);
    else if (s.type === 'file') {
      const page = new SiAttachmentPage({
        project: p, section: s, flash: (m, ms) => this.host.flash(m, ms), pickFiles: (l, x) => this.host.pickFiles(l, x),
        change: (label, f) => this.change(p, label, f),
        saveTyped: this.kept(p).typed.save,
        pdfPages: (b) => import('../render/pdf-page').then((m) => m.pdfPages(b)),
        redraw: () => { this.shownKey = ''; this.refresh(); },
      });
      out.append(page.el);
      this.attachShown(page);
    } else {
      out.append(el('p', 'muted si-note', `${TYPE_LABELS[s.type] ?? s.type} sections can’t be edited in Chemweave yet; they are kept as they are.`));
    }
  }

  /**
   * A Data section's general procedures: each one's name, title, text (printed once at the start
   * of the section under "Name: Title") and the sentence its compounds get, its {placeholders}
   * filled on each compound's Experimental procedure field. Insert ▸ General Procedure adds one.
   */
  private gpCard(out: HTMLElement, s: SiSection): void {
    const p = this.project!;
    const gps = p.generalProcedures(s);
    const card = el('div', 'si-card');
    const h = el('h3', 'si-sub', 'General procedures');
    addInfo(h, 'Printed once at the start of the section, each under its heading “Name: Title” (in the contents). A compound chooses one in its Experimental procedure field and gets its compound sentence there: {GP}, {scale}, {yield}, {product} and {purification} fill themselves in; any other {placeholder} (such as {starting material}) gets a box to type in on the compound. Insert ▸ General Procedure adds one; a deleted one goes to the Trash.');
    card.append(h);
    if (!gps.length) card.append(el('p', 'muted si-note', 'None yet: Insert ▸ General Procedure adds one.'));
    gps.forEach((gp, i) => {
      const id = String(gp.id);
      const box = el('div', 'si-gp');
      const top = el('div', 'si-gp-top');
      const name = el('input', 'si-gp-name');
      name.value = partText(gp.name);
      name.setAttribute('aria-label', 'Name');
      name.placeholder = 'General Procedure A';
      this.bind(name, () => void this.act(() => p.updateGeneralProcedure(id, { name: name.value.trim() }), false));
      const title = el('input', 'si-gp-title');
      title.value = partText(gp.title);
      title.setAttribute('aria-label', 'Title');
      title.placeholder = 'Title (optional), e.g. Reduction of aryl methyl ketones';
      this.bind(title, () => void this.act(() => p.updateGeneralProcedure(id, { title: title.value.trim() }), false));
      const users = p.gpUsers(id);
      const up = el('button', 'si-mini', '▲');
      up.type = 'button';
      up.title = 'Move up (the order they print in)';
      up.disabled = i === 0;
      up.addEventListener('click', () => void this.act(() => p.moveGeneralProcedure(id, -1)));
      const down = el('button', 'si-mini', '▼');
      down.type = 'button';
      down.title = 'Move down';
      down.disabled = i === gps.length - 1;
      down.addEventListener('click', () => void this.act(() => p.moveGeneralProcedure(id, 1)));
      const rm = el('button', 'si-mini', '✕');
      rm.type = 'button';
      rm.title = 'Delete the general procedure (to the Trash; compounds using it keep the choice, with a warning)';
      rm.addEventListener('click', () => void (async () => {
        const msg = users.length ? `${users.length} compound${users.length === 1 ? ' uses' : 's use'} it (${users.map((c) => this.idOf(c)).join(', ')}); they keep the choice and get a warning until you choose another.` : 'It moves to the project Trash; restore it from Project ▸ Trash.';
        const go = await askChoice(`Delete ${partText(gp.name) || 'General Procedure'}`, msg, [{ value: 'go', label: 'Delete', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
        if (go === 'go') await this.act(() => p.deleteGeneralProcedure(id));
      })());
      top.append(name, title, up, down, rm);
      const textLab = el('div', 'si-gp-label', 'Procedure');
      const textBox = new SiRichBox('', { label: this.label, mentionable: this.mentionable, refused: (m) => this.host.flash(m), changed: (v, knew) => void this.act(() => p.writeGpText(id, v, knew), false, undefined, () => textBox) }, true, 'The procedure as it prints under its heading: To a solution of {starting material} in…');
      this.boxes.push(textBox);
      textBox.el.dataset.src = gpSrc(s.id, id);
      // (text that couldn't be read stays locked: typing into the empty box would save over the file)
      textBox.load(p.readGpText(s, id));
      const sentLab = el('div', 'si-gp-label', 'Compound sentence');
      addInfo(sentLab, 'What each compound made by this procedure prints at the start of its procedure. {GP} is this procedure’s name; {scale}, {yield}, {product} and {purification} come from the compound’s fields; other {placeholders} are typed on the compound.');
      const sentence = new SiRichBox(partText(gp.sentence), { label: this.label, mentionable: this.mentionable, refused: (m) => this.host.flash(m), changed: (v) => void this.act(() => p.updateGeneralProcedure(id, { sentence: v }), false, undefined, () => sentence) }, false, 'Prepared according to {GP} from {starting material} ({scale}).');
      this.boxes.push(sentence);
      // (who uses it: one line at the bottom, cut short with "…" when long; View Compounds lists them all)
      const foot = el('div', 'si-gp-foot');
      const ids = users.map((c) => this.idOf(c)).join(', ');
      const used = el('span', 'muted si-gp-users', users.length ? `Used by ${ids}` : 'Not used yet');
      if (users.length) used.title = `Used by ${ids}`;
      foot.append(used);
      if (users.length) {
        // (not locked in a read-only project: it only shows them)
        const view = el('button', 'si-btn si-gp-view', `View Compounds (${users.length})…`);
        view.type = 'button';
        view.title = 'List the compounds that use this general procedure, each a link to its page';
        view.addEventListener('click', () => this.gpUsersWindow(partText(gp.name) || 'General Procedure', users));
        foot.append(view);
      }
      box.append(top, textLab, textBox.el, sentLab, sentence.el, foot);
      card.append(box);
    });
    out.append(card);
  }

  /** A window listing the compounds that use a general procedure; clicking one goes to its page. */
  private gpUsersWindow(gpName: string, users: SiCompound[]): void {
    const list = el('div', 'si-gp-userlist');
    for (const c of users) {
      const b = el('button', 'si-gp-user');
      b.type = 'button';
      b.append(el('b', '', this.idOf(c)), document.createTextNode(` ${compoundName(c)}`));
      b.title = 'Go to this compound’s page';
      b.addEventListener('click', () => {
        b.closest('dialog')?.close();
        this.go({ kind: 'compound', id: c.id });
      });
      list.append(b);
    }
    void ask(`Compounds Using ${gpName}`, [], { ok: 'Close', noCancel: true, body: list, note: 'Each compound whose Experimental procedure uses this general procedure, in the section’s order; each goes to its compound’s page.' });
  }

  /**
   * A Custom section's text, and an editor for each of its tables (in the text's order). New
   * Table adds one at the end of the text, its caption on the line under it; Ctrl+clicking a
   * table's or figure's caption line in the text goes to its editor.
   */
  private textCard(out: HTMLElement, s: SiSection): void {
    const p = this.project!;
    const t = el('div', 'si-card');
    const th = el('div', 'si-head-row');
    const h = el('h3', 'si-sub', 'Text');
    addInfo(h, 'The section’s text. Lines starting with # are headings. Mention a compound, table or figure with @ (it prints as its ID or label). A table or figure shows here as a tag where it goes in the text: drag the tag to move it, double-click it to go to the table or figure, edited with its caption under the text (Insert ▸ Table adds one), and right-click it to delete it from that place or to copy a figure (a copy pasted is a figure of its own).');
    th.append(h);
    t.append(th);
    out.append(t);
    const drawn = this.drawn;
    void this.pendingOf(p).then(() => p.readSectionText(s)).then(async (text) => {
      // (another page was drawn while the text was read: this one is gone)
      if (drawn !== this.drawn || this.project !== p) return;
      // each figure's and table's caption, for its tag in the text (a project open read-only: an
      // older one's still on its line, shown as if moved)
      const caps = new Map<string, string>();
      const tables = new Map<string, Json | null>();
      for (const q of parseMarkup(text)) if (q.table && isCaptionTableId(q.table) && !tables.has(q.table)) tables.set(q.table, await p.readTable(s, q.table).catch(() => null));
      if (drawn !== this.drawn || this.project !== p) return;
      const figs = (s.data.figures && typeof s.data.figures === 'object' && !Array.isArray(s.data.figures) ? s.data.figures : {}) as Json;
      const old = liftCaptions(text, (kind, id) => kind === 'figure' ? (Object.hasOwn(figs, id) ? figs[id] : null) : tables.get(id));
      // (a caption typed in a figure's or table's editor: saved as the text's own saves are, after
      // any older caption still on a line is moved, in one step of Undo)
      const captionStep = (save: () => Promise<void>): Promise<void> => this.change(p, 'Edit', async () => { await p.liftSectionCaptions(s, old.inline); await save(); });
      // (keyed by kind and id: an older project's figure and table can share an id)
      const key = (kind: 'figure' | 'table', id: string): string => `${kind}:${id}`;
      for (const [id, b] of Object.entries(figs)) { const c = storedCaption(b); if (c !== null) caps.set(key('figure', id), c); }
      for (const [id, b] of tables) { const c = storedCaption(b); if (c !== null) caps.set(key('table', id), c); }
      for (const c of old.captions) caps.set(key(c.kind, c.id), c.caption);
      // An older project's captions, still on their lines, show as if moved (they are, with the first
      // change to the text: liftSectionCaptions). A line whose figure or table is missing, or one
      // placed twice with different captions, keeps its caption, to type in.
      // (the figures and tables in the text's order: a tag dragged to a new place draws the page
      // again, so their editors and numbering follow it)
      const order = (v: string): string => parseMarkup(v).flatMap((q) => (q.table ? [key('table', q.table)] : q.figure ? [key('figure', q.figure)] : [])).join('\n');
      let shownOrder = order(old.text);
      let editors: (SiTableEditor | SiFigureEditor)[] = [];
      const box = new SiRichBox(old.text, {
        label: this.label, mentionable: this.mentionable,
        objectTitle: (kind: 'figure' | 'table', id: string) => placeholderText(kind, captionPlain(caps.get(key(kind, id)) ?? '', this.label), this.kindLabels.get(labelKey(kind, id)) ?? this.kindAutoLabels.get(labelKey(kind, id)) ?? (kind === 'figure' ? 'Figure' : 'Table')),
        refused: (m: string) => this.host.flash(m),
        // (an older project's captions moved to their figures and tables first, in the same step of Undo)
        changed: (v, knew) => {
          // (the order taken as shown only once it is saved: a save that failed redraws on the next)
          const now = order(v);
          void this.act(async () => { await p.liftSectionCaptions(s, old.inline); await p.writeSectionText(s, v, knew); shownOrder = now; }, now !== shownOrder, undefined, () => box);
        },
        pasteObject: (e, place) => void this.pasteFigure(s, e, place, old.inline, box),
        holdsObject: (e) => this.host.pasteHoldsDrawing?.(e) === true,
        figureFrom: (id, mark) => {
          const from = this.figureSection(s, id);
          if (!from || (mark && !this.sameFigure(from, id, mark))) return null;
          return from === s ? 'here' : 'other';
        },
        figureMark: (id) => { const from = this.figureSection(s, id); return from ? this.figureMark(from, id) : ''; },
        pasteFigures: (v, copies, knew) => this.pasteCopies(s, v, copies, old.inline, () => box, knew),
        copyRich: (x, h) => void this.host.copyRich(x, h),
        objectMenu: (at, kind, id, nth, copy) => {
          const name = kind === 'figure' ? 'Figure' : 'Table';
          const editor = editors.find((x) => x.id === id && x instanceof SiTableEditor === (kind === 'table'));
          popupMenu(at.x, at.y, [
            [`Go To ${name}`, () => editor?.focus(), !!editor],
            ...(kind === 'figure' ? [['Copy Figure', copy] as [string, () => void]] : []),
            null,
            [`Delete ${name}`, () => void this.removeObject(s, kind, id, nth), !p.readOnly],
          ]);
        },
      }, true, 'Type the section’s text');
      this.boxes.push(box);
      box.el.dataset.src = sectionSrc(s.id);
      t.append(box.el);
      // the tables and figures under the text, in its order
      // (one editor for each table or figure, however many times the text names it: two would each save their own copy over the other's)
      let nt = 0, nf = 0;
      const seen = new Set<string>();
      editors = parseMarkup(text).flatMap((x): (SiTableEditor | SiFigureEditor)[] => {
        const id = x.table ?? x.figure;
        const kind = x.table ? 'table' : 'figure';
        // (by kind and id: a figure and a table of an older project can share an id, and each has its editor)
        if (!id || seen.has(key(kind, id))) return [];
        seen.add(key(kind, id));
        // (its caption typed: kept by the figure or table, and its tag in the text says it; one
        // placed twice with different captions on its lines keeps them there, typed in the text)
        const captioned = old.inline.has(key(kind, id)) ? {} : {
          caption: (cid: string) => caps.get(key(kind, cid)) ?? '',
          captionChanged: (cid: string, v: string) => { caps.set(key(kind, cid), v); box.refreshObjects(); },
          captionStep,
          goToText: (cid: string) => this.goToTag(box, kind, cid),
          captionSrc: (cid: string) => captionSrc(s.id, kind, cid),
        };
        if (x.table) return [new SiTableEditor({ ...this.tableHost(s), ...captioned }, x.table, this.kindLabels.get(labelKey('table', x.table)) ?? `Table ${++nt} of the section`)];
        if (x.figure) return [new SiFigureEditor({ ...this.figureHost(s), ...captioned }, x.figure, this.kindLabels.get(labelKey('figure', x.figure)) ?? `Figure ${++nf} of the section`)];
        return [];
      });
      for (const e of editors) {
        e.setTitle('', this.kindAutoLabels.get(labelKey(e instanceof SiTableEditor ? 'table' : 'figure', e.id)) ?? '');
        out.append(e.el);
        if (e instanceof SiTableEditor) { this.tables.push(e); await e.load(); } else this.figures.push(e);
        if (drawn !== this.drawn) return;
      }
      this.lockFields(out);
      const made = editors.find((x) => labelKey(x instanceof SiTableEditor ? 'table' : 'figure', x.id) === this.focusTable);
      if (made) {
        this.focusTable = '';
        made.focus();
        if (made instanceof SiTableEditor) { this.tableChosen(made); this.showRibbonTab('table'); } else { this.figureChosen(made); this.showRibbonTab('figure'); }
      }
      // Ctrl+click (⌘-click) on a table's or figure's caption line goes to it, as a link in Word does
      // (not a double-click, which selects a word of the caption, and starts a triple-click's line)
      // (and a double-click on a figure's or table's tag)
      box.el.addEventListener('click', (e) => {
        if (!(e.ctrlKey || e.metaKey) && !(e.detail === 2 && (e.target as HTMLElement).closest('.si-object-tag'))) return;
        const id = (e.target as HTMLElement).closest<HTMLElement>('[data-table]')?.dataset.table;
        const fig = (e.target as HTMLElement).closest<HTMLElement>('[data-figure]')?.dataset.figure;
        const to = editors.find((x) => (id !== undefined ? x instanceof SiTableEditor && x.id === id : x instanceof SiFigureEditor && x.id === fig));
        if (!to) return;
        e.preventDefault();
        to.focus();
      });
    }).catch((e) => { if (drawn === this.drawn) t.append(el('p', 'muted si-note', `The section’s text could not be read: ${e instanceof Error ? e.message : String(e)}`)); });
  }

  /** A figure's or table's tag in a section's text brought into view and lit up for a moment (its editor's Go To Text). */
  private goToTag(box: SiRichBox, kind: 'figure' | 'table', id: string): void {
    const line = [...box.el.querySelectorAll<HTMLElement>('.si-object-line')].find((l) => (kind === 'table' ? l.dataset.table : l.dataset.figure) === id);
    if (!line) { this.host.flash('This is no longer in the text.'); return; }
    scrollToItem(line);
    line.classList.add('si-found');
    setTimeout(() => line.classList.remove('si-found'), HIGHLIGHT_MS);
  }

  private tableHost(s: SiSection): ConstructorParameters<typeof SiTableEditor>[0] {
    const p = this.project!;
    return {
      project: p,
      section: s,
      cellsBeside: (t) => this.tables.reduce((n, e) => n + (e === t ? 0 : e.size), 0),
      flash: (m) => this.host.flash(m),
      whose: (e, box) => this.whoseBox(p, e, box),
      saveTyped: this.kept(p).typed.save,
      label: this.label,
      mentionable: this.mentionable,
      pickFiles: (l, x) => this.host.pickFiles(l, x),
      editStructure: (c, title, done, style) => this.draw(c, title, done, style),
      drawingFiles: (d, style) => this.host.drawingFiles(d, style),
      contentsOfCdxml: (x) => this.host.contentsOfCdxml(x),
      readClipboard: (e) => this.host.readClipboard(e),
      contentsOf: (m) => this.host.contentsOf(m),
      selectionChanged: (t) => this.tableState(t),
      remove: (t) => this.removeObject(s, 'table', t.id),
      textWidth: () => this.tableTextWidth(s),
      painter: () => (this.tableUI.painting ? this.tableUI.pen : null),
      stopPainting: () => this.tableUI.setPainting(false),
      labelChanged: () => this.labelTyped(p),
      step: (label, f) => this.change(p, label, f),
      pickCompound: async () => {
        const list = p.compounds.filter((c) => p.hasStructure(c));
        const [c] = await pickFromList('Compound', list, (x) => this.idOf(x), (x) => compoundName(x), 'No compound has a structure yet.');
        return c ? { id: c.id, mol: await p.readStructure(c) } : null;
      },
    };
  }

  private figureHost(s: SiSection): ConstructorParameters<typeof SiFigureEditor>[0] {
    const p = this.project!;
    return {
      ...this.tableHost(s),
      saved: () => { if (p.tookOutside()) this.showOutside(p); },
      chosen: (f) => { this.tableChosen(null); this.figureChosen(f); },
      isChosen: (f) => this.activeFigure === f,
      remove: (f) => this.removeObject(s, 'figure', f.id),
    };
  }

  /**
   * A new figure at the end of a Custom section's text, its picture from a file, the drawing
   * tools, the clipboard or a compound (nothing is made when none is given).
   */
  private async newFigure(s: SiSection, how: 'picture' | 'draw' | 'paste' | 'compound' | 'name'): Promise<void> {
    const p = this.project!;
    await this.commitAll();
    const rev = p.revision;
    // (the picture is written with the figure, in one step of Undo)
    const pics = new SiPictures(this.tableHost(s), true);
    let rel: string | null = null, caption = 'Caption of the figure';
    let notes: string[] = [];
    try {
      if (how === 'picture') rel = await pics.fromFile('Picture for the figure');
      else if (how === 'paste') rel = await pics.fromClipboard();
      else if (how === 'draw') rel = await pics.draw('', 'Figure');
      else if (how === 'name') {
        // (as Document mode's Structure from Name: a drawing, kept as a picture you can draw again)
        const got = await this.fromName('The structure becomes a figure at the end of the section’s text.');
        if (got) { rel = await pics.fromDrawing(got.contents); notes = got.notes; }
      } else {
        const got = await pics.fromCompound();
        if (got) { rel = got.rel; caption = `Structure of **@{${got.id}}**`; }
      }
    } catch (e) { this.host.flash(`The picture could not be added: ${e instanceof Error ? e.message : String(e)}`); return; }
    if (!rel) return;
    const id = newId('f');
    // (into the project it was drawn for, also when another tab is shown by now: a switch ends the drawing)
    try {
      await this.change(p, 'Insert Figure', async () => {
        // (a project read from its files again meanwhile, as after a sync: the same section as it is now)
        if (p.revision !== rev) s = p.sections.find((x) => x.id === s.id) ?? s;
        if (!p.sections.includes(s)) throw new SiProjectError(READ_AGAIN);
        await p.addObjects(s, [id], async (made) => {
          const file = await pics.writePending(rel, made, s);
          await p.setFigureEntry(s, id, { file, [CAPTION_KEY]: caption });
          const text = (await p.readSectionText(s)).trimEnd();
          await p.writeSectionText(s, `${text ? text + '\n' : ''}!figure{${id}}`);
        });
      });
    } catch (e) { this.host.flash(e instanceof SiProjectError ? e.message : `Could not save the change: ${e instanceof Error ? e.message : String(e)}`, 8000); }
    this.kept(p).stale = true;
    if (this.project !== p) return;
    this.shownKey = '';
    this.refresh();
    this.focusTable = labelKey('figure', id);
    // (the name reader's notes once the figure is in)
    if (notes.length && (s.data.figures as Json | undefined)?.[id]) this.nameNotes(notes);
  }

  /**
   * Ctrl+V of a drawing or picture in a Custom section's text: a new figure (as Insert ▸ Paste
   * Picture makes) on the caret's line, or after it.
   */
  private async pasteFigure(s: SiSection, e: ClipboardEvent, place: (para: Paragraph) => string, keepInline: ReadonlySet<string>, box: SiRichBox): Promise<void> {
    const p = this.project;
    if (!p) return;
    // (read while the paste event lasts: its clipboard data is gone after it)
    const chosen = selectionIn(box.el), reading = this.clipboard(e);
    // (the picture is written with the figure, in one step of Undo)
    const pics = new SiPictures(this.tableHost(s), true);
    let rel: string | null = null;
    try {
      const got = await reading;
      if (!got) return;
      // (text after all, such as a SMILES with no drawing to be found: typed in as text, as a paste of text is)
      if (got.kind === 'text') {
        // (into the box it was given for, also when another has the keys by now)
        if (!box.el.isConnected) { this.host.flash('The page was drawn again while the clipboard was read, so nothing was pasted. Paste it again.'); return; }
        // (the person may type elsewhere by now: the keys go back there after it)
        let back = (): void => {};
        if (!box.el.contains(document.activeElement)) { back = keysNow(); box.el.focus({ preventScroll: true }); if (chosen) selectIn(box.el, chosen); }
        typeInto(box.el, got.text, (m) => this.host.flash(m));
        back();
        return;
      }
      rel = await pics.fromPasted(got);
      if (!rel && got.kind !== 'picture') this.host.flash('The clipboard has no picture or drawing. Copy a structure in ChemDraw or Chemweave, or a picture, first.');
    } catch (err) { this.host.flash(`The picture could not be added: ${err instanceof Error ? err.message : String(err)}`); return; }
    if (!rel) return;
    if (this.project !== p) { this.host.flash('Another file was opened while the clipboard was read, so nothing was pasted. Paste it again.'); return; }
    // (the text it was pasted into has gone from the page: put in that box it would be saved over what the text says now)
    if (!box.el.isConnected) { this.host.flash('The page was drawn again while the clipboard was read, so nothing was pasted. Paste it again.'); return; }
    const id = newId('f');
    const knew = [...box.knew], text = place(parseMarkup(`!figure{${id}}`)[0]);
    await this.focusPasted(box, id, () => this.savePasted(s, keepInline, () => box, { ids: [id], add: async (t, made) => {
      if (!parseMarkup(t).some((x) => x.figure === id) || hasFigure(s, id)) return;
      const file = await pics.writePending(rel!, made);
      await p.setFigureEntry(s, id, { file, [CAPTION_KEY]: 'Caption of the figure' });
    } }, text, knew));
  }

  /** The figure just pasted gets the focus when the page is drawn again with it, unless the person is in another box by then. */
  private async focusPasted(box: SiRichBox, id: string, save: () => Promise<void>): Promise<void> {
    const key = labelKey('figure', id), at = document.activeElement;
    if (!at || at === document.body || box.el.contains(at)) this.focusTable = key;
    // (by what the person does, a press outside the box or Tab: drawing the page again moves the focus itself)
    const elsewhere = (e: Event): void => {
      const left = e instanceof KeyboardEvent ? e.key === 'Tab' : !(e.target instanceof Node && box.el.contains(e.target));
      if (left && this.focusTable === key) this.focusTable = '';
    };
    for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, elsewhere, true);
    try { await save(); } finally { for (const type of ['pointerdown', 'keydown']) document.removeEventListener(type, elsewhere, true); }
  }

  /** Save a box's text with the figures just pasted in it, and with those of earlier pastes that could not be saved: the text alone would name figures that aren't there. */
  private savePasted(s: SiSection, keepInline: ReadonlySet<string>, box: () => SiRichBox, paste: PastedFigures, text: string, knew: readonly string[], label?: string): Promise<void> {
    const p = this.project!;
    const save = (t: string, was: readonly string[]): Promise<void> => {
      const pasted = [...box().pasted];
      return this.act(async () => {
        // (the box's text shows an older project's captions as moved: they are moved first)
        await p.liftSectionCaptions(s, keepInline);
        await p.checkSectionText(s, t, was);
        await p.addObjects(s, pasted.flatMap((x) => x.ids), async (made) => {
          for (const x of pasted) await x.add(t, made);
          await p.writeSectionText(s, t);
        });
        const b = box();
        b.pasted = b.pasted.filter((x) => !pasted.includes(x));
        if (!b.pasted.length) b.withPasted = null;
      }, true, undefined, box, label);
    };
    box().pasted.push(paste);
    box().withPasted = (t, was) => void save(t, was);
    return save(text, knew);
  }

  /** The section that keeps a figure of a text (this one first), if one of the project's still does. */
  private figureSection(s: SiSection, id: string): SiSection | null {
    return [s, ...(this.project?.sections ?? [])].find((x) => hasFigure(x, id)) ?? null;
  }

  /**
   * What tells a figure copied from this project from one of the same id in another version of it (a copy of the
   * project's folder has the same ids): the project as it is open now, and a sum of the figure's own entry, for the
   * project closed and opened again between the copy and the paste.
   */
  private figureMark(from: SiSection, id: string): string {
    const p = this.project!;
    let open = OPEN_IDS.get(p);
    if (!open) OPEN_IDS.set(p, open = newId('o'));
    let sum = 0;
    for (const ch of JSON.stringify((from.data.figures as Json)[id]) ?? '') sum = (Math.imul(sum, 31) + ch.codePointAt(0)!) | 0;
    return `${open} ${(sum >>> 0).toString(36)}`;
  }

  /** Whether the figure `id` is the one marked `mark` when it was copied: of this project as it is open, or the same entry. */
  private sameFigure(from: SiSection, id: string, mark: string): boolean {
    const now = this.figureMark(from, id).split(' '), was = mark.split(' ');
    return now.some((x, k) => x === was[k]);
  }

  /** Figures copied from a text and pasted in one: each a figure of its own, in one step of Undo with the text. */
  private pasteCopies(s: SiSection, text: string, copies: FigureCopy[], keepInline: ReadonlySet<string>, box: () => SiRichBox, knew: readonly string[]): void {
    const p = this.project!;
    const save = (): Promise<void> => this.savePasted(s, keepInline, box, { ids: copies.map((c) => c.id), add: async (t, made) => {
      const placed = new Set(parseMarkup(t).map((x) => x.figure));
      for (const c of copies) {
        // (taken out of the text again before it was saved, or saved already)
        if (!placed.has(c.id) || hasFigure(s, c.id)) continue;
        const from = this.figureSection(s, c.from);
        if (!from) throw new SiProjectError('The copied figure is no longer in the project.');
        await p.copyTextFigure(from, c.from, s, c.id, c.caption, made);
      }
    } }, text, knew, 'Paste');
    // (the copy gets the focus when the page is drawn again with it; a figure cut and pasted back is no copy, and its text is saved all the same)
    const last = copies[copies.length - 1];
    void (last ? this.focusPasted(box(), last.id, save) : save());
  }

  /**
   * A figure or table taken out of a Custom section's text with its caption; its file goes to the
   * Trash. `nth` (from 0): the place in the text right-clicked, when it has several.
   */
  private async removeObject(s: SiSection, kind: 'figure' | 'table', id: string, nth?: number): Promise<void> {
    const p = this.project!;
    await this.commitAll();
    const what = this.kindLabels.get(labelKey(kind, id)) ?? (kind === 'figure' ? 'the figure' : 'the table');
    // (a paragraph copied: only its first place in the text goes, and the figure or table stays)
    const uses = await p.textObjectUses(s, kind, id).catch(() => 1);
    const text = uses > 1
      ? `${what.charAt(0).toUpperCase()}${what.slice(1)} is placed ${uses} times in the text. Delete ${nth === undefined ? 'its first place' : 'this place'}? It stays in its other place${uses > 2 ? 's' : ''}, with its caption${kind === 'figure' ? ' and picture' : ''}.${nth === undefined ? ' (To delete another place, right-click it in the text.)' : ''}`
      : `Delete ${what} and its caption? ${kind === 'figure' ? 'Its picture goes' : 'It goes'} to the project’s Trash; Project ▸ Trash can put it back.`;
    const go = await askChoice(`Delete ${kind === 'figure' ? 'Figure' : 'Table'}`, text, [{ value: 'go', label: 'Delete', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
    if (go !== 'go') return;
    await this.act(() => p.deleteTextObject(s, kind, id, nth ?? 0));
  }

  /**
   * Structure to Name: each compound's checked IUPAC name in its Name field. One compound's name
   * replaces what is there (after asking); for a section only empty names are filled.
   */
  /** Ribbon ▸ Name from PubChem: the compound's IUPAC name from PubChem (SI Assistant's "Look up name (PubChem)"). */
  private async nameFromPubChem(c: SiCompound | null): Promise<void> {
    const p = this.project!;
    if (!c) { this.host.flash('Select a compound first: its name is looked up by its structure.'); return; }
    if (!p.hasStructure(c)) { this.host.flash('Add a structure first: the name is looked up by the structure.'); return; }
    await this.readFacts(p);
    const mol = this.mols.get(c.id);
    const facts = mol ? this.facts.get(mol) ?? null : null;
    if (!facts) { this.host.flash('This structure could not be read, so it can’t be looked up.', 6000); return; }
    if (facts.polymer) { this.host.flash(POLYMER_NAME, 8000); return; }
    // (no InChIKey, with the reason: a numbered repeat group too large to draw out, say)
    if (!facts.inchikey && !facts.info && facts.error) { this.host.flash(`${facts.error} It can’t be looked up in PubChem.`, 8000); return; }
    if (!(await SiMode.pubchemOk())) return;
    this.host.flash('Looking the structure up in PubChem…', 10000);
    const flat = withoutRacemicCenters(mol!), flatKey = flat ? (await this.host.siFacts([flat]).catch(() => null))?.[0]?.inchikey ?? '' : '';
    const got = await lookupName(facts.inchikey ?? '', facts.pieces.length || 1, undefined, /MDLV30\/STE(?:RAC|REL)\d/.test(mol!), flatKey);
    // (the lookup takes up to 10 s: the name is for the structure it was asked for, in this project)
    if (!this.sameStructure(p, c, mol!)) { this.host.flash('The structure changed (or another project is showing) while PubChem was asked, so its name was not used. Look it up again.', 8000); return; }
    if (got.status === 'error' || got.status === 'not_found') { await ask('Name from PubChem', [], { ok: 'Close', noCancel: true, note: got.message }); return; }
    const v = valuesOf(c).name;
    const now = v && typeof v === 'object' && !Array.isArray(v) ? String((v as Json).text ?? '') : '';
    if (got.status === 'no_stereo') {
      const go = await askChoice('Name from PubChem', `${got.message}\n\nPubChem’s name: ${got.name}`, [{ value: 'no', label: 'Cancel' }, { value: 'yes', label: now ? 'Replace the Name' : 'Use It', primary: true }], 'no');
      if (go !== 'yes') return;
    } else if (now && now !== got.name) {
      const go = await askChoice('Name from PubChem', `Replace the name “${now}” with PubChem’s name “${got.name}”?`, [{ value: 'no', label: 'Keep Mine' }, { value: 'yes', label: 'Replace', primary: true }], 'no');
      if (go !== 'yes') return;
    }
    if (!this.sameStructure(p, c, mol!)) { this.host.flash('The structure changed (or another project is showing) meanwhile, so PubChem’s name was not used. Look it up again.', 8000); return; }
    // (said only when the name was written: a save that failed has said so)
    let done = false;
    // (a Name field taken off the page comes back with the name asked for, in the same step)
    await this.act(async () => { if (!fieldKeys(c).includes('name')) await p.addField(c, { key: 'name' }); await p.setValue(c, 'name', { ...(v && typeof v === 'object' && !Array.isArray(v) ? v : {}), text: got.name, from_pubchem: { cid: got.cid, name: got.name, stereo: got.status === 'found' } }); done = true; });
    if (done) this.host.flash(got.message, 6000);
  }

  /** Whether a compound in a project still has the structure (molfile) some slow work started from, in the project showing. */
  private sameStructure(p: SiProject, c: SiCompound, mol: string): boolean {
    return this.project === p && p.compounds.includes(c) && this.kept(p).mols.get(c.id) === mol;
  }

  private static pubchemAsked = false;
  /** The note before the first lookup of a session: only the InChIKey is sent (false: cancelled). */
  private static async pubchemOk(): Promise<boolean> {
    let skip = false;
    try { skip = localStorage.getItem('si.pubchem.skipNote') === '1'; } catch { /* (no storage) */ }
    if (skip || SiMode.pubchemAsked) return true;
    const go = await askChoice('Name from PubChem', 'To look up the name, the structure’s InChIKey (a short code calculated from the structure) is sent to PubChem, a public database of the US National Institutes of Health. Nothing else is sent. PubChem only knows compounds that are already public: look up an unpublished compound only if you are happy for its InChIKey to be sent.', [
      { value: 'cancel', label: 'Cancel' },
      { value: 'always', label: 'Look Up, Don’t Ask Again' },
      { value: 'go', label: 'Look Up', primary: true },
    ], 'cancel');
    if (go === 'cancel') return false;
    SiMode.pubchemAsked = true;
    if (go === 'always') try { localStorage.setItem('si.pubchem.skipNote', '1'); } catch { /* (no storage) */ }
    return true;
  }

  private async structureToName(list: SiCompound[]): Promise<void> {
    const p = this.project!;
    const todo = list.filter((c) => p.hasStructure(c));
    if (!todo.length) { this.host.flash(list.length ? 'Draw the compound’s structure first.' : 'Select a compound, or a Data section with unnamed compounds.'); return; }
    if (todo.length === 1 && compoundName(todo[0])) {
      const go = await askChoice('Structure to Name', `Replace the name “${compoundName(todo[0])}” with the structure’s IUPAC name?`, [{ value: 'go', label: 'Replace Name', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
      if (go !== 'go') return;
    }
    let named = 0, why = '', failed = false;
    for (const c of todo) {
      const mol = await p.readStructure(c).catch(() => '');
      const got = await this.host.nameStructure(mol).catch((e: unknown) => ({ ok: false as const, message: e instanceof Error ? e.message : String(e) }));
      if (this.project !== p) { this.host.flash('Another project is showing now, so Structure to Name stopped. Run it again.', 6000); return; }
      // (a structure redrawn while it was named keeps its own name: the new name was for the old drawing)
      if (!p.compounds.includes(c) || (await p.readStructure(c).catch(() => '')) !== mol) { why = 'The structure changed while it was being named, so the name was not used.'; continue; }
      if (!got.ok) { why = got.message; continue; }
      const v = valuesOf(c).name;
      failed = true;
      await this.act(async () => { if (!fieldKeys(c).includes('name')) await p.addField(c, { key: 'name' }); await p.setValue(c, 'name', { ...(v && typeof v === 'object' && !Array.isArray(v) ? v : {}), text: capitalizeName(got.name) }); named++; failed = false; });
      // (not saved: the reason is on the screen, and the rest would fail too)
      if (failed) return;
    }
    if (todo.length === 1) this.host.flash(named ? 'Named from its structure; you can change the name.' : why || 'No name found.', named ? 3000 : 6000);
    else this.host.flash(`Named ${named} of ${todo.length} compounds${named < todo.length ? '; the others have no name the namer could confirm' : ''}.`, 6000);
  }

  /** A new table at the end of a Custom section's text. */
  private async newTable(s: SiSection): Promise<void> {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    await this.commitAll();
    if (this.project !== p) return;
    const id = newId('t');
    await this.act(() => p.addObjects(s, [id], async (made) => {
      await p.writeMadeTable(s, { ...newTable(id), [CAPTION_KEY]: 'Caption of the table' }, made);
      const text = (await p.readSectionText(s)).trimEnd();
      await p.writeSectionText(s, `${text ? text + '\n' : ''}!table{${id}}`);
    }));
    this.focusTable = labelKey('table', id);
  }
  /** A table or figure just made, by kind and id (labelKey): its editor is picked once it shows. */
  private focusTable = '';

  /**
   * An X-ray structure section's page (src/ui/si-xray.ts): the CIF (Crystal Structure ▸ Choose CIF),
   * the structure as it prints (double-click it for the crystal structure window, whose view is
   * saved back to the section), its caption (automatic or typed) and the crystal data table.
   */
  private xrayCard(out: HTMLElement, s: SiSection): void {
    const p = this.project!;
    const page = new SiXrayPage({
      project: p,
      section: s,
      flash: (m, ms) => this.host.flash(m, ms),
      pickFiles: (l, x) => this.host.pickFiles(l, x),
      label: this.label,
      mentionable: this.mentionable,
      compounds: () => p.compounds.map((c) => ({ id: c.id, label: `${this.idOf(c)} ${compoundName(c)}`.trim() })),
      idOf: (id) => { const c = p.compounds.find((x) => x.id === id); return c ? this.idOf(c) : '??'; },
      redraw: () => { this.shownKey = ''; this.refresh(); },
      copyRich: (t, h) => this.host.copyRich(t, h),
      change: (f, label = 'Edit') => this.change(p, label, f),
      saveTyped: this.kept(p).typed.save,
    });
    this.xrayPage = page;
    out.append(page.el);
    this.xrayShown(page);
  }

  /**
   * The Spectra section's page: how spectra are set out when compiled (SI Assistant's defaults,
   * SPEC §13k.12), saved in its section.json. A spectrum's own settings (set on its compound's
   * spectra page under this section in the tree, src/ui/si-spectra.ts) win over these.
   */
  private spectraCard(out: HTMLElement, s: SiSection): void {
    const p = this.project!;
    const now = sectionDefaults(s);
    // (a setting that decides whether other controls are there: the page is drawn again, so they follow it)
    const SHOWS_OTHERS: (keyof SpectrumLayout)[] = ['spectrum_frame', 'struct_frame', 'caption', 'link_style'];
    const save = (key: keyof SpectrumLayout, value: unknown): Promise<void> => this.act(() =>
      // (every setting, in SI Assistant's order and form, so either program reads the file the same; put back when it can't be saved)
      this.savedOr(s.data, () => { s.data.defaults = defaultsJson({ ...sectionDefaults(s), [key]: value }); }, () => p.saveSection(s)), SHOWS_OTHERS.includes(key));
    const card = el('div', 'si-card');
    const h = el('h3', 'si-sub', 'How spectra are printed');
    addInfo(h, 'Every compound’s spectra (its Spectra field, and Additional files set to “Spectra section”) are printed here, compound by compound, each with its header line and the compound’s structure and ID on it. A spectrum’s own settings, set on its compound’s spectra page (under this section in the list), win over these.');
    card.append(h);
    const row = (title: string): HTMLElement => { const r = el('div', 'si-parts si-spectra-row'); r.append(el('span', 'si-spectra-group', title)); card.append(r); return r; };
    const choice = (r: HTMLElement, label: string, key: keyof SpectrumLayout, options: [string, string][], tip: string): void => {
      const cell = el('label', 'si-part');
      cell.title = tip;
      cell.append(el('span', 'si-plabel', label));
      const sel = el('select');
      for (const [v, t] of options) { const o = el('option', '', t); o.value = v; sel.append(o); }
      sel.value = String(now[key]);
      sel.addEventListener('change', () => void save(key, key === 'per_page' ? Number(sel.value) : sel.value));
      cell.append(sel);
      r.append(cell);
    };
    const tick = (r: HTMLElement, label: string, key: keyof SpectrumLayout, tip: string): void => {
      const cell = el('label', 'si-part');
      cell.title = tip;
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !!now[key];
      box.addEventListener('change', () => void save(key, box.checked));
      cell.append(box, el('span', '', label));
      r.append(cell);
    };
    const num = (r: HTMLElement, label: string, key: keyof SpectrumLayout, min: number, max: number, k: number, tip: string, suffix = '', step = ''): void => {
      const cell = el('label', 'si-part');
      cell.title = tip;
      cell.append(el('span', 'si-plabel', label));
      const box = el('input', 'si-num');
      box.type = 'number';
      box.min = String(min);
      box.max = String(max);
      if (step) box.step = step;
      const shown = (l: SpectrumLayout): string => String(Math.round(Number(l[key]) * k * 100) / 100);
      box.value = shown(now);
      const showSaved = this.bind(box, () => {
        // (an emptied box changes nothing; and the box shows the value saved, held within its limits, unless more was typed in it meanwhile)
        const typed = box.value;
        const v = typed.trim() ? Number(typed) : NaN;
        const back = (): void => { if (box.value === typed) showSaved(shown(sectionDefaults(s))); };
        if (Number.isFinite(v)) void save(key, v / k).then(back); else back();
      }, false);
      cell.append(box);
      if (suffix) cell.append(el('span', 'si-plabel', suffix));
      r.append(cell);
    };
    const color = (r: HTMLElement, label: string, key: keyof SpectrumLayout, tip: string): void => {
      const cell = el('label', 'si-part');
      cell.title = tip;
      cell.append(el('span', 'si-plabel', label));
      const box = el('input');
      box.type = 'color';
      box.value = String(now[key]);
      box.addEventListener('change', () => void save(key, box.value));
      cell.append(box);
      r.append(cell);
    };
    const pages = row('Pages');
    choice(pages, 'Spectra per page', 'per_page', [['1', '1'], ['2', '2'], ['4', '4']], 'Two are stacked on a portrait page and side by side on a landscape one; four make a 2 × 2 grid.');
    choice(pages, 'Orientation', 'orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], 'Spectra pages can be set to landscape while the rest of the SI remains portrait.');
    tick(pages, 'Header line', 'header_line', 'The line above each spectrum, e.g. “2a — ¹H NMR (400 MHz, CDCl₃)”, from its peak report (or the header typed for it).');
    tick(pages, 'Auto-crop', 'auto_crop', 'Trim the white margins around each spectrum and scale it to fit (axes are preserved; only blank margins are trimmed).');
    tick(pages, 'Frame', 'spectrum_frame', 'Draw a frame around each spectrum.');
    if (now.spectrum_frame) {
      num(pages, 'Width', 'spectrum_frame_width', 0.1, 5, 1, 'The frame’s line width in points.', 'pt', '0.1');
      color(pages, 'Color', 'spectrum_frame_color', 'The frame’s color.');
    }
    const box = row('Structure and ID');
    tick(box, 'Show', 'struct_box', 'The compound’s structure and ID on a box over each spectrum (Org. Lett. asks for spectra labeled with both).');
    choice(box, 'Place', 'struct_place', [['on', 'On the spectrum'], ['auto', 'On blank space'], ['above', 'Above the spectrum'], ['beside', 'Beside the spectrum']], 'On the spectrum: in the selected corner. On blank space: over an empty region of the spectrum as close to that corner as possible (above the spectrum if none fits). Above or beside: outside the spectrum, scaling the spectrum to make room. A manually dragged box stays where placed.');
    choice(box, 'Corner', 'corner', [['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right']], 'The corner for the box, or the starting corner for On blank space (a manually dragged box stays where placed).');
    tick(box, 'Shrink to fit', 'auto_shrink', 'On blank space only: when the structure doesn’t fit any blank space at its size, make it smaller step by step, down to the size beside.');
    num(box, 'Down to', 'auto_min_scale', 25, 400, 100, 'On blank space only: the smallest the structure is made to fit.', '%');
    num(box, 'Structure size', 'struct_scale', 25, 400, 100, '100 % is the structure’s own size, no larger than 1.5 × 1.1 in.', '%');
    num(box, 'ID size', 'id_size', 0, 24, 1, 'The ID’s size in points; 0 is the text size.', 'pt');
    tick(box, 'Bold ID', 'id_bold', 'The ID in bold.');
    tick(box, 'Caption', 'caption', 'A caption under the structure, e.g. “¹H NMR (CDCl₃, 500 MHz)”, from the peak report (or the caption typed for the spectrum).');
    if (now.caption) num(box, 'Caption size', 'caption_size', 5, 18, 1, 'The caption’s size in points.', 'pt', '0.5');
    color(box, 'Background', 'struct_bg', 'The box’s background, so the structure reads over the spectrum.');
    tick(box, 'Frame', 'struct_frame', 'Draw a frame around the box.');
    if (now.struct_frame) {
      num(box, 'Width', 'struct_frame_width', 0.1, 5, 1, 'The box frame’s line width in points.', 'pt', '0.1');
      color(box, 'Color', 'struct_frame_color', 'The box frame’s color.');
    }
    const links = row('Links');
    tick(links, 'Peak reports to spectra', 'nmr_links', 'In the PDF, Word file and compiled document, “¹H NMR” at the start of a peak report links to the page with the compound’s ¹H NMR spectrum (Ctrl+click in Chemweave and Word).');
    tick(links, 'Spectra back to compounds', 'link_back', 'Each spectrum’s header line links back to the compound’s data.');
    choice(links, 'Link Style', 'link_style', [['plain', 'Like normal text'], ['blue', 'Color'], ['blue_underline', 'Color and underline']], 'How these links are formatted (the table of contents’ links keep their own style; Table of contents ▸ Link to sections, on the project’s page, turns them off).');
    if (now.link_style !== 'plain') color(links, 'Color', 'link_color', 'The links’ color.');
    const hrms = row('HRMS');
    tick(hrms, 'Print HRMS reports', 'hrms_reports', 'Each compound’s HRMS report files (PDFs, pictures and text files), after the spectra in a sub-section “HRMS reports”. A compound can say otherwise in its HRMS field.');
    // spectra with settings of their own
    const own = p.compounds.reduce((n, c) => n + spectrumItems(c).filter(([, i]) => i.layout || i.pages).length, 0);
    if (own) {
      const reset = el('button', 'si-btn', `Apply Defaults to All Spectra (${own})…`);
      reset.type = 'button';
      reset.title = 'Remove every spectrum’s own settings and dragged places, so all of them follow the settings above';
      reset.addEventListener('click', () => void (async () => {
        const go = await askChoice('Apply Defaults to All Spectra', `${own} spectrum file${own === 1 ? ' has' : 's have'} settings of ${own === 1 ? 'its' : 'their'} own (and perhaps a structure box dragged to a place of ${own === 1 ? 'its' : 'their'} own). They will all follow the settings above.`, [{ value: 'go', label: 'Apply Defaults', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
        if (go !== 'go') return;
        await this.act(async () => {
          // (one that can't be saved keeps its settings, and is named at the end; the others go on)
          const failed: string[] = [];
          let why = '';
          for (const c of p.compounds) {
            let touched = false;
            const was = cloneJson(c.data);
            for (const [, i] of spectrumItems(c)) if (i.layout || i.pages) { delete i.layout; delete i.pages; touched = true; }
            // (put back when it can't be saved)
            if (touched) try { await p.saveCompound(c); } catch (e) { if (!(e instanceof ChangedOutsideError)) putBack(c.data, was); failed.push(this.idOf(c)); why ||= e instanceof Error ? e.message : String(e); }
          }
          if (failed.length) this.host.flash(`Could not apply the defaults to the spectra of ${failed.length > 5 ? `${failed.slice(0, 5).join(', ')} and ${failed.length - 5} more` : failed.join(', ')}: ${why}`, 8000);
        });
      })());
      card.append(reset);
    }
    out.append(card);
  }

  // ---------------------------------------------------------------- a compound's page

  private compoundPage(out: HTMLElement, c: SiCompound): void {
    const p = this.project!;
    const s = p.section(c.sectionId);
    const required = new Set(defaultFieldsOf(s).filter((e) => e.required).map((e) => e.key));
    // the header: structure, ID and name, formula and masses
    const head = el('div', 'si-card si-cpd-head');
    const pic = el('button', 'si-struct');
    pic.type = 'button';
    pic.title = 'Click to draw or change the structure';
    pic.addEventListener('click', () => this.editStructure(c));
    pic.addEventListener('paste', (e) => { e.preventDefault(); void this.pasteStructure(c, e); });
    const info = el('div', 'si-cpd-info');
    const line = el('div', 'si-cpd-title');
    const cid = el('b', 'si-cid'), cname = el('span', 'si-cpd-name');
    line.append(cid, cname);
    const facts = el('div', 'si-cpd-facts muted', p.hasStructure(c) ? '' : 'No structure yet.');
    const chips = el('div', 'si-chips');
    const done = el('span', 'si-chip');
    const idChip = el('button', 'si-chip si-chip-btn');
    // (drawn again in place after each change, so the fields being typed in are never made again)
    this.headPaint = (): void => {
      cid.textContent = this.idOf(c);
      cname.textContent = compoundName(c) || 'unnamed compound';
      const k = p.completion(c);
      done.className = `si-chip ${k.filled === k.total ? 'ok' : ''}`;
      done.textContent = `${k.filled} / ${k.total} required`;
      done.title = k.missing.length ? 'Missing: ' + k.missing.join(', ') : '';
      idChip.textContent = idOverride(c) ? `Manual ID ${idOverride(c)}` : 'ID from table';
    };
    this.headPaint();
    idChip.type = 'button';
    idChip.title = 'Change the compound’s ID (a Manual ID, or the one in its section’s ID table)';
    idChip.addEventListener('click', () => void this.run('manual-id'));
    const shown = el('button', 'si-chip si-chip-btn si-dismissed-chip');
    shown.type = 'button';
    shown.hidden = true;
    shown.title = 'Show the warnings ignored for this compound (with Restore), or hide them again';
    shown.addEventListener('click', () => { this.showDismissed = !this.showDismissed; this.paintWarnings(); });
    chips.append(done, idChip, shown);
    // (its spectra page, under the Spectra section, when it has spectra: the page that sets out how they print)
    // (shown while it has spectra: a spectrum added or taken off on this page shows or hides it at once)
    const spectraSec = (): SiSection | undefined => (spectrumItems(c).some(([, i]) => i.file) ? p.sections.find((x) => x.type === 'spectra') : undefined);
    const goSpectra = el('button', 'si-chip si-chip-btn', 'Go To Spectra');
    goSpectra.type = 'button';
    goSpectra.title = 'Open this compound’s spectra page in the Spectra section: how its spectra print, the structure box on each';
    goSpectra.addEventListener('click', () => { const sec = spectraSec(); if (sec) this.go({ kind: 'spectra', id: c.id, section: sec.id }); });
    goSpectra.hidden = !spectraSec();
    chips.append(goSpectra);
    const paint = this.headPaint;
    this.headPaint = (): void => { paint(); goSpectra.hidden = !spectraSec(); };
    if (c.schemeId) {
      // (SI Assistant's scheme note: whether its structure prints with its data or in the scheme)
      const k2 = p.scheme(c.schemeId);
      const drawn = allBoxes(k2).some(([b]) => b.compound === c.id);
      const sch = el('button', 'si-chip si-chip-btn', `Scheme “${String(k2.data.name || 'Scheme')}”`);
      sch.type = 'button';
      sch.title = drawn ? 'Part of this scheme page: its structure is not printed with its data (the scheme is). Click to open the scheme.' : 'Part of this scheme page, not drawn in the scheme: its structure is printed with its data. Click to open the scheme.';
      sch.addEventListener('click', () => this.go({ kind: 'scheme', id: k2.id }));
      chips.append(sch);
    }
    const headWarn = el('div', 'si-fwarn si-head-warn');
    headWarn.dataset.key = '';
    headWarn.hidden = true;
    info.append(line, facts);
    head.append(pic, info, chips, headWarn);
    out.append(head);
    if (p.hasStructure(c)) void this.fillStructure(c, pic, facts);
    else { this.shownMols.set(c, ''); pic.innerHTML = '<span class="muted">Draw<br>structure</span>'; }

    const card = el('div', 'si-card si-fields');
    // (a Spectra field its section requires that the page lacks, as a compound written by an import can: its paste
    // area alone, before Notes, so a spectrum can be pasted in; the first one pasted adds the field to the page. Not
    // marked required, nor its kept spectra listed, as the page doesn't count or print them until then; none on a
    // project open read-only, where nothing can be pasted)
    // (nor when the person took the Spectra field off this page on purpose)
    const removed = removedFieldsOf(c);
    let spectraRow = required.has('spectra') && !fieldKeys(c).includes('spectra') && !removed.some((e) => e.key === 'spectra') && !p.readOnly ? ALL_FIELDS.get('spectra') : undefined;
    for (const e of fieldsOf(c)) {
      const def = fieldDef(e);
      if (!def || def.kind === 'structure') continue;
      if (spectraRow && def.key === 'notes') { card.append(this.fieldRow(c, spectraRow, false, true)); spectraRow = undefined; }
      card.append(this.fieldRow(c, def, required.has(def.key)));
    }
    if (spectraRow) card.append(this.fieldRow(c, spectraRow, false, true));
    const unknown = fieldsOf(c).filter((e) => !fieldDef(e)).map((e) => e.key);
    if (unknown.length) card.append(el('p', 'muted si-note', `Kept as they are (made by a newer version): ${unknown.join(', ')}.`));
    // the fields taken off this page: each one click from coming back, with what was typed in it
    const back = removed.map((e) => fieldDef(e)).filter((d): d is FieldDef => !!d && !fieldKeys(c).includes(d.key));
    if (back.length) {
      const line = el('div', 'si-removed');
      const lab = el('span', 'si-removed-label', 'Removed:');
      addInfo(lab, 'Fields taken off this compound’s page only: they aren’t printed, counted or warned about, and Apply Section Fields leaves them off. Click one to add it back with what was typed in it.');
      line.append(lab);
      for (const d of back) {
        const b = el('button', 'si-chip si-chip-btn si-removed-btn');
        b.type = 'button';
        b.innerHTML = svg('add', 11);
        b.append(...(d.htmlLabel ? richLabelNodes(d.htmlLabel) : fieldLabelNodes(d.label)));
        b.title = `Add ${d.label} back to this compound’s page`;
        b.disabled = p.readOnly;
        b.addEventListener('click', () => void this.act(() => p.addField(c, { key: d.key }), true, undefined, undefined, 'Add Field'));
        line.append(b);
      }
      card.append(line);
    }
    out.append(card);
  }

  /** The compounds whose page is, or was, shown → the structure it showed: a paste over another one, which another program saved since, is asked about. */
  private shownMols = new WeakMap<SiCompound, string>();

  private async fillStructure(c: SiCompound, pic: HTMLElement, facts: HTMLElement): Promise<void> {
    const p = this.project!;
    const mol = await p.readStructure(c).catch(() => null);
    if (mol !== null) this.shownMols.set(c, mol);
    if (mol === null) { pic.textContent = 'Structure'; facts.textContent = 'The structure file could not be read.'; return; }
    const shown = this.host.pictureOf(mol);
    if (shown) pic.innerHTML = shown; else pic.textContent = 'Structure';
    const key = mol;
    // (no answer from the engine, as while it loads or restarts, is not kept: the page is drawn again when it is ready)
    if (!this.analyzed.has(key)) { const got = await this.host.analyze(mol).then((r) => r, () => undefined); if (got !== undefined) this.analyzed.set(key, got); }
    const a = this.analyzed.get(key);
    if (a?.wildcard) facts.textContent = 'It has a wildcard atom (*), which stands for any atom, so it has no one formula or mass.';
    else if (a?.note) facts.textContent = a.note;
    else if (a) {
      facts.replaceChildren();
      facts.append(formulaNode(a.formula), document.createTextNode(` · MW ${a.mw.toFixed(2)} · Exact mass ${a.exact.toFixed(4)}`));
    }
  }

  /** The field last typed in or clicked on a compound page (Remove Field… offers it first). */
  private lastField: { compound: string; key: string } | null = null;

  /** Take a field off one compound's page, as one step of Undo. */
  private async removeField(c: SiCompound, def: FieldDef): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (p.readOnly) { this.host.flash('This project is open read-only.'); return; }
    let done = false;
    await this.act(async () => { await p.removeField(c, def.key); done = true; }, true, undefined, undefined, 'Remove Field');
    // (not when it could not be saved: the reason is on the screen)
    if (done) this.host.flash(`Removed ${def.label} from this compound only. What was typed in it is kept: Undo, or click it on the Removed line, to add it back.`);
  }

  /** `pasteOnly`: an attachments field the page lacks, shown as its empty paste area only. */
  private fieldRow(c: SiCompound, def: FieldDef, required: boolean, pasteOnly = false): HTMLElement {
    const p = this.project!;
    const row = el('div', 'si-field');
    row.dataset.key = def.key;
    // (the field Remove Field… on the ribbon offers first)
    row.addEventListener('focusin', () => { this.lastField = { compound: c.id, key: def.key }; });
    const lab = el('div', 'si-flabel');
    lab.append(...(def.htmlLabel ? richLabelNodes(def.htmlLabel) : fieldLabelNodes(def.label.replace(/ \(private, never printed\)$/, ''))));
    if (required) lab.append(el('span', 'si-req', '*'));
    if (def.description) addInfo(lab, def.description);
    const body = el('div', 'si-fbody');
    const flag = el('button', 'si-flag');
    flag.type = 'button';
    const f = flagsOf(c)[def.key];
    // (its flags and comments: SI Assistant's flag, and ones left in the Live Preview)
    const notes = p.openFlagsByPlace().get(`${c.id}/${def.key}`) ?? [];
    const flagged = notes.some((x) => x.isFlag);
    flag.innerHTML = svg('flag');
    flag.classList.toggle('on', flagged);
    flag.classList.toggle('noted', !flagged && notes.length > 0);
    flag.title = notes.length ? `${notes.length === 1 ? (flagged ? `Flagged${f?.by ? ' by ' + f.by : ''}: ${partText(notes[0].flag.comment) || '(no comment)'}` : 'A comment') : `${notes.length} flags and comments`}. Click to see ${notes.length === 1 ? 'it' : 'them'}: reply, resolve or delete.` : 'Flag this field for checking';
    flag.setAttribute('aria-pressed', String(flagged));
    flag.addEventListener('click', async () => {
      if (notes.length) { this.flagPopover(flag, notes.map((x) => x.anchor), { compound: c.id, field: def.key }); return; }
      const got = await ask('Flag for Checking', [{ name: 'comment', label: 'What to check', value: '', placeholder: 'e.g. Rf measured in the wrong eluent' }], { ok: 'Flag' });
      if (got) await this.act(() => p.setFlag(c, def.key, true, got.comment.trim()), true, undefined, undefined, 'Flag Field');
    });
    row.append(lab, body, flag);
    // Remove Field: this compound only (Notes stays on every page; a paste area alone has no field to take off)
    if (def.removable !== false && !pasteOnly && !p.readOnly) {
      const x = el('button', 'si-flag si-fremove');
      x.type = 'button';
      x.innerHTML = svg('remove');
      x.title = `Remove ${def.label} from this compound only (what was typed in it is kept: add it back from the Removed line)`;
      x.setAttribute('aria-label', `Remove ${def.label} from this compound`);
      x.addEventListener('click', () => void this.removeField(c, def));
      row.append(x);
    } else row.append(el('span'));
    if (def.kind === 'parts') this.partsEditor(body, c, def);
    if (def.key === 'hrms') this.hrmsExtra(body, c);
    else if (def.kind === 'richtext' || def.kind === 'notes') {
      if (def.key === 'procedure') this.procedureEditor(body, c);
      else this.textBox(body, c, def.key, def.kind === 'notes' ? 'Private notes (never printed)' : '');
    } else if (def.kind === 'nmr') this.nmrEditor(body, c);
    else if (def.kind === 'citations') this.citationsEditor(body, c);
    else if (def.kind === 'attachments') this.attachmentsEditor(body, c, def, pasteOnly);
    else if (def.kind === 'private') body.append(this.storedBox(c));
    const warn = el('div', 'si-fwarn');
    warn.dataset.key = def.key;
    warn.hidden = true;
    body.append(warn);
    return row;
  }

  // ---------------------------------------------------------------- spectra and files

  /**
   * A compound's Spectra or Additional files: each file with a small picture of it (a PDF's first
   * page, a picture itself), its name and its values (a spectrum's type, header and caption; a
   * file's caption, placement and label), with ▲ to move it up and ✕ to take it off (to the Trash).
   * Files are added with Insert ▸ Spectra or Files.
   */
  private attachmentsEditor(body: HTMLElement, c: SiCompound, def: FieldDef, pasteOnly = false): void {
    const p = this.project!;
    const list = (): Json[] => (Array.isArray(valuesOf(c)[def.key]) ? (valuesOf(c)[def.key] as Json[]) : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    // (spectra in the order they print in: by type, or as set by hand with Move Up and Move Down)
    const items = pasteOnly ? [] : def.key === 'spectra' ? spectrumItems(c).filter(([k]) => k === 'spectra').map(([, it]) => it) : list();
    const wrap = el('div', 'si-att-list');
    if (!items.length) wrap.append(el('span', 'muted', def.key === 'spectra' ? 'None yet: copy a spectrum in Mnova, click here and press Ctrl+V, or use Insert ▸ Spectra.' : 'None yet: use Insert ▸ Files to add files.'));
    if (def.key === 'spectra') {
      // (a paste target: click the list, then Ctrl+V; the text boxes inside keep their own paste)
      wrap.tabIndex = 0;
      wrap.title = 'Click here, then press Ctrl+V to paste a spectrum copied in Mnova';
      wrap.addEventListener('paste', (e) => { if ((e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return; e.preventDefault(); void this.pasteSpectrum(c, e); });
    }
    items.forEach((it, i) => {
      const file = partText(it.file);
      const row = el('div', 'si-att');
      const thumb = el('div', 'si-att-thumb');
      void this.thumbnail(p.attachmentPath(c, def, file)).catch(() => null).then((src) => {
        if (src) { const img = el('img'); img.src = src; img.alt = file; thumb.append(img); }
        else thumb.textContent = file.slice(file.lastIndexOf('.') + 1).toUpperCase() || 'FILE';
      });
      const info = el('div', 'si-att-info');
      const name = el('div', 'si-att-name', file || 'file');
      name.title = file;
      info.append(name);
      const parts = el('div', 'si-parts');
      for (const part of def.itemParts ?? []) {
        const cell = el('label', 'si-part');
        const short = ATT_SHORT[part.key] ?? part.label?.replace(/ \(empty = automatic\)$/, '') ?? part.key;
        cell.append(el('span', 'si-plabel', short));
        const now = partText(it[part.key]);
        let input: HTMLInputElement | HTMLSelectElement;
        if (part.kind === 'choice') {
          const sel = el('select');
          sel.add(new Option(part.default ? '' : '(not set)', ''));
          for (const ch of part.choices ?? []) sel.add(new Option(part.choiceLabels?.[ch] ?? ch, ch));
          if (part.default) sel.options[0].remove();
          if (now && !(part.choices ?? []).includes(now)) sel.add(new Option(now, now));
          sel.value = now || String(part.default ?? '');
          input = sel;
        } else {
          const inp = el('input');
          inp.value = now;
          const auto = part.key === 'struct_caption' ? captionText(c, { ...it, struct_caption: '' }) : part.key === 'title' && def.key === 'spectra' ? headerParts(c, { ...it, title: '' }, this.idOf(c), 1).join('') : '';
          inp.placeholder = auto ? `auto: ${scriptText(spectrumRuns([auto], true, p.settings.format_text !== false))}` : part.label?.includes('automatic') ? 'automatic' : part.placeholder ?? '';
          input = inp;
          cell.classList.add('si-att-wide');
        }
        if (part.label?.includes('automatic')) cell.title = `${part.label}`;
        input.setAttribute('aria-label', `${file} ${short}`);
        const save = (): void => void this.act(async () => {
          if (p.readOnly) throw new SiProjectError('This SI project is open read-only.');
          const target = list().find((x) => x.file === file);
          if (!target) return;
          const v = input.value.trim();
          await p.changeCompound(c, [def.key], () => { if (v) target[part.key] = v; else delete target[part.key]; });
          // (spectra are listed in the order they print, by type: drawn again, with the header each gets now)
        }, def.key === 'spectra' && part.key === 'type', c);
        if (input instanceof HTMLInputElement) this.bind(input, save); else input.addEventListener('change', save);
        cell.append(input);
        parts.append(cell);
      }
      info.append(parts);
      const tools = el('div', 'si-att-tools');
      const up = el('button', 'si-mini', '▲');
      up.type = 'button';
      up.title = 'Move up (the order they print in)';
      up.disabled = i === 0;
      up.addEventListener('click', () => void this.act(async () => {
        if (p.readOnly) throw new SiProjectError('This SI project is open read-only.');
        // (what is kept in memory changes only once it is saved: a save that fails leaves the page as it is)
        const values = valuesOf(c);
        const hadList = def.key in values, oldList = values[def.key];
        const hadOrder = 'spectra_order' in c.data, oldOrder = c.data.spectra_order;
        const save = async (): Promise<void> => {
          try { await p.saveCompound(c); } catch (e) {
            // (refused over another program's change: what is in memory is that program's now)
            if (e instanceof ChangedOutsideError) throw e;
            if (hadList) values[def.key] = oldList; else delete values[def.key];
            if (hadOrder) c.data.spectra_order = oldOrder; else delete c.data.spectra_order;
            throw e;
          }
        };
        if (def.key === 'spectra') {
          // (spectra print by type, or in the order set by hand: moved there, as the ribbon's Move Up does)
          const order = spectrumItems(c).map(([key, x]): [string, string] => [key, partText(x.file)]);
          const k = order.findIndex(([key, f]) => key === 'spectra' && f === file);
          let j = k - 1;
          while (j >= 0 && order[j][0] !== 'spectra') j--;
          if (k < 0 || j < 0) return;
          [order[j], order[k]] = [order[k], order[j]];
          c.data.spectra_order = order;
          await save();
          return;
        }
        const all = list();
        const k = all.findIndex((x) => x.file === file);
        if (k <= 0) return;
        const other = all[k - 1];
        [all[k - 1], all[k]] = [all[k], all[k - 1]];
        // (an appendix file in an order set by hand moves up there too, when it is after the other there)
        if (Array.isArray(oldOrder)) {
          const manual = [...oldOrder];
          const at = (f: unknown): number => manual.findIndex((e) => Array.isArray(e) && e[0] === def.key && e[1] === partText(f));
          const a = at(other.file), b = at(file);
          if (a >= 0 && b > a) { [manual[a], manual[b]] = [manual[b], manual[a]]; c.data.spectra_order = manual; }
        }
        values[def.key] = all;
        await save();
      }));
      const del = el('button', 'si-mini', '✕');
      del.type = 'button';
      del.title = 'Remove this file (it goes to the Trash)';
      del.addEventListener('click', async () => {
        const go = await askChoice(`Remove ${file}`, 'The file and its metadata move to the project Trash and can be restored.', [{ value: 'go', label: 'Remove', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
        if (go === 'go') await this.act(async () => { await p.removeAttachment(c, def, file); this.forgetThumbs(p); });
      });
      tools.append(up, del);
      row.append(thumb, info, tools);
      wrap.append(row);
    });
    body.append(wrap);
  }

  /** A small picture of an attached file (a PDF's first page, a picture), kept while the project is open; null for other files. */
  private thumbnail(path: string): Promise<string | null> {
    const p = this.project!;
    const k = this.kept(p);
    let got = k.thumbs.get(path);
    if (!got) {
      const made = (async () => {
        const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
        const mime = PICTURE_MIME[ext];
        if (ext !== 'pdf' && !mime) return null;
        const bytes = await p.folder.readBytes(path).catch(() => null);
        if (!bytes) return null;
        if (mime) {
          const shown = await asPrinted(bytes, pictureMime(path, bytes) ?? mime), url = URL.createObjectURL(new Blob([shown.bytes as BlobPart], { type: shown.mime }));
          // (given back when the project closes, or its files change: forgetThumbs)
          if (this.keptOf.get(p) === k && k.thumbs.get(path) === got) k.urls.push(url); else { URL.revokeObjectURL(url); return null; }
          return url;
        }
        const { pdfFirstPage } = await import('../render/pdf-page');
        return (await pdfFirstPage(bytes))?.src ?? null;
      })();
      // (one that failed, a PDF page that couldn't be made or its code that didn't load, is not kept: it is tried again next time)
      got = made.catch(() => { if (k.thumbs.get(path) === got) k.thumbs.delete(path); return null; });
      k.thumbs.set(path, got);
    }
    return got;
  }

  /** A project's files changed (one added, removed, put back or replaced): its small pictures are made again when next shown. */
  private forgetThumbs(p: SiProject): void {
    const k = this.keptOf.get(p);
    if (!k) return;
    const old = k.urls;
    k.urls = [];
    k.thumbs = new Map();
    // (pictures on the page now have loaded theirs; a moment's grace for one still loading)
    setTimeout(() => { for (const u of old) URL.revokeObjectURL(u); }, 2000);
  }

  // ---------------------------------------------------------------- HRMS

  /** Under the HRMS boxes: M (a salt's piece, or a typed formula) and the calculated m/z with the error. */
  private hrmsExtra(body: HTMLElement, c: SiCompound): void {
    const p = this.project!;
    const value = (): Json => { const v = valuesOf(c).hrms; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {}; };
    const line = el('div', 'si-parts si-hrms-m');
    const mIs = el('label', 'si-part si-species');
    mIs.append(el('span', 'si-plabel', 'M is'));
    const sel = el('select');
    sel.setAttribute('aria-label', 'M is');
    sel.addEventListener('change', () => { const typed = sel.value; void this.act(async () => { await p.setPart(c, 'hrms', 'species', typed); await this.saveFound(c, p); }, false, c); });
    mIs.append(sel);
    const fcell = el('label', 'si-part');
    fcell.append(el('span', 'si-plabel', 'M formula'));
    const formula = el('input');
    formula.value = partText(value().formula);
    formula.setAttribute('aria-label', 'M formula');
    formula.title = 'Type M’s formula to use instead of the structure’s (the adduct is still applied). Leave empty to use the structure.';
    this.bind(formula, () => { const typed = formula.value.trim(); void this.act(async () => { await p.setPart(c, 'hrms', 'formula', typed); await this.saveFound(c, p); }, false, c); });
    fcell.append(formula);
    // the ion label printed in the SI, when it isn't the adduct (e.g. [M−Br]⁺ for a salt: SI Assistant SPEC §13f.3)
    const pcell = el('label', 'si-part si-ion-label');
    const pname = el('span', 'si-plabel', 'Printed as');
    addInfo(pname, 'The ion as printed in the SI, such as [M−Br]⁺ for a bromide salt whose cation is M with the adduct [M]⁺. Empty: automatic, from Project Settings ▸ Output ▸ HRMS ion for salts. The calculated m/z doesn’t change.');
    const printed = el('input');
    printed.value = partText(value()[ION_LABEL_KEY]);
    printed.setAttribute('aria-label', 'Printed as');
    this.bind(printed, () => void this.act(async () => { await p.setPart(c, 'hrms', ION_LABEL_KEY, printed.value.trim(), ['reports', 'print_reports', 'found_from']); }, false, c));
    pcell.append(pname, printed);
    line.append(mIs, fcell, pcell);
    const calc = el('div', 'si-calc muted');
    const note = el('div', 'si-found-note muted');
    note.hidden = true;
    const picks = el('div', 'si-found-picks');
    picks.hidden = true;
    body.append(line, calc, note, picks, this.reportsBox(c));
  }

  /** The species choice and the calculated line, from the compound as it is now. */
  private paintHrms(c: SiCompound, calc: HTMLElement): void {
    const p = this.project!;
    const value = ((): Json => { const v = valuesOf(c).hrms; return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {}; })();
    const facts = this.factsOf(c);
    const waiting = p.hasStructure(c) && !this.mols.has(c.id);
    this.paintReports(c);
    // M is: only for a structure in pieces (a salt)
    const sel = calc.parentElement?.querySelector<HTMLSelectElement>('.si-species select');
    // (with the adduct: [M−Br]+ makes the automatic M the whole salt as drawn)
    const auto = (() => { try { return hrmsSpecies(facts, { species: value.species ?? '', adduct: value.adduct ?? '', ionization: value.ionization ?? '' }); } catch { return null; } })();
    if (sel) {
      const cell = sel.closest<HTMLElement>('.si-species')!;
      cell.hidden = !auto?.choices;
      if (auto?.choices && auto.automatic) {
        const opts = [new Option(`Automatic (${auto.automatic[1]})`, ''), ...auto.choices.map(([k, label]) => new Option(label, k))];
        opts[0].title = 'The largest piece that is not a common counter-ion (halide, BF₄⁻, PF₆⁻, OTf⁻, NTf₂⁻, TFA⁻, BArF⁻, Na⁺, K⁺, NBu₄⁺…); the largest piece if all are.';
        sel.replaceChildren(...opts);
        sel.value = auto.key;
      }
      const input = calc.parentElement?.querySelector<HTMLInputElement>('.si-hrms-m label:not(.si-ion-label) input');
      if (input) {
        input.placeholder = auto ? `auto: ${speciesLabel(auto.info)}` : 'e.g. C12H13NO';
        input.classList.toggle('si-manual', !!partText(value.formula).trim());
      }
    }
    const printed = calc.parentElement?.querySelector<HTMLInputElement>('.si-ion-label input');
    if (printed) {
      const auto = printedIonLabel(p.settings, facts, { ...value, [ION_LABEL_KEY]: '' });
      printed.placeholder = auto ? `auto: ${adductDisplay(auto)}` : '';
      printed.classList.toggle('si-manual', !!partText(value[ION_LABEL_KEY]).trim());
    }
    calc.classList.remove('bad');
    calc.title = '';
    if (waiting) { calc.textContent = 'Calculating the expected m/z…'; return; }
    let sp;
    try { sp = hrmsSpecies(facts, value); } catch (e) { calc.textContent = e instanceof ChemError ? e.message : String(e); calc.classList.add('bad'); return; }
    if (!sp) {
      calc.textContent = facts?.generic.length ? `The structure has a generic atom (${facts.generic.join(', ')}): type M’s formula to calculate the expected m/z.` : 'Add a structure (or type M’s formula) to calculate the expected m/z.';
      return;
    }
    const [r, problem] = compoundHrms(p, c, facts);
    // (an M formula typed "Fe2+", its count read as atoms: how to write a charge of 2+, in case that is meant)
    const hint = sp.manual ? chargeCountHint(partText(value.formula), facts) : '';
    if (!r && !hrmsAdduct(value)) { calc.textContent = 'The adduct isn’t decided, so the expected m/z isn’t calculated.'; return; }
    if (!r) { calc.textContent = [problem, hint].filter(Boolean).join(' '); calc.classList.toggle('bad', !!problem); return; }
    const mono = monoisotopic(r);
    const adduct = hrmsAdduct(value);
    calc.replaceChildren();
    calc.append('Calcd for ', formulaNode(mono.formula));
    if (sp.manual) {
      const differs = auto && !sameFormula(auto.info.counts, sp.info.counts) ? ` (structure gives ${formulaCharacters(auto.info.formula)})` : '';
      calc.append(el('span', 'si-manual-mark', ' ✎'));
      calc.title = `Custom M formula${differs}.`;
    }
    calc.append(` ${adductDisplay(adduct)}: `, el('b', '', mono.mz.toFixed(4)));
    if (r.found !== null && r.ppm !== null) {
      const peak = r.matched && r.matched !== mono ? ` (compared with the ${r.matched.mz.toFixed(4)} peak, ${formulaCharacters(r.matched.formula)})` : '';
      // (an error that couldn't be calculated is shown as a problem, never with a check mark)
      const ppm = Number.isFinite(r.ppm) ? `${r.ppm >= 0 ? '+' : ''}${r.ppm.toFixed(1)} ppm` : '';
      const bad = outOfTolerance(r);
      calc.append(`; found ${r.found.toFixed(4)}${peak} · Δ `, el('span', bad ? 'si-bad' : 'si-good', !ppm ? 'not calculated' : bad ? `${ppm} (outside ±${r.tolerance} ppm)` : `${ppm} ✓`));
    }
    const label = printedIonLabel(p.settings, facts, value);
    if (label.trim() !== adduct.trim()) calc.append(`; printed as ${adductDisplay(label)}`);
    if (hint) calc.append(' · ', el('span', 'si-charge-hint', hint));
    // a salt drawn with its counter-ion, still on [M+H]+ (or negative ESI's automatic [M−H]−): offer the adduct that names it ([M−Br]⁺), never set by itself
    const automatic = !partText(value.adduct).trim();
    const offered = !sp.manual && (sp.key === '' || sp.key === 'whole') && (adduct.trim() === '[M+H]+' || (automatic && adduct === '[M−H]−')) && !p.readOnly ? suggestedSaltAdduct(facts) : null;
    // (in negative mode only one that gives an anion)
    const salt = offered && adduct === '[M−H]−' && !/[−-]$/.test(offered) ? null : offered;
    if (salt) {
      const use = el('button', 'si-link', `Use ${adductDisplay(salt)}`);
      use.title = `A salt drawn with its counter-ion is usually reported as ${adductDisplay(salt)}: M is then the whole salt as drawn, which loses that counter-ion.`;
      use.addEventListener('click', () => void this.act(async () => {
        await p.setPart(c, 'hrms', 'adduct', salt);
        const box = calc.parentElement?.querySelector<HTMLInputElement>('input[aria-label="HRMS Adduct"]');
        if (box) this.showSaved(box, salt);
        await this.saveFound(c, p);
      }, false, c));
      calc.append(' ', use);
    }
    const shownPeaks = r.peaks.filter((x) => x.abundance >= 5).slice(0, 6);
    addInfo(calc, `Isotope pattern (m/z): ${shownPeaks.map((x) => `${x.mz.toFixed(4)} (${x.abundance.toFixed(1)}%)`).join(', ')}`);
  }

  // ---------------------------------------------------------------- the live preview (SI Assistant §13k.8)

  private live: { el: HTMLElement; host: HTMLElement; ruler: HTMLElement; state: HTMLElement; empty: HTMLElement; notice: HTMLElement; view: DocView | null; shown: string } = null!;
  /** The Spectra section whose Live Preview shows every spectrum (Preview All Spectra), until another page is chosen. */
  private spectraAllFor: { project: SiProject; id: string } | null = null;
  private liveOn = true;
  /** Compile puts the SI page's flags in as comments (the ribbon's Flags as Comments; remembered on this computer). */
  private liveTimer = 0;
  private liveBusy = false;
  private liveAgain = false;

  /** The pane on the right: "Live Preview" with its state, zoom and ▸ to fold it to a strip. */
  private livePane(): typeof this.live {
    try { this.liveOn = localStorage.getItem('si.livePreview') !== 'off'; } catch { /* (on) */ }
    const wrap = el('div', 'si-live');
    const strip = el('button', 'si-live-strip', 'Live Preview');
    strip.type = 'button';
    strip.title = 'Show the live preview (Ctrl+Shift+L)';
    // (on a page with nothing to preview the strip opens it anyway, to say so)
    strip.addEventListener('click', () => this.setLive(true));
    const grip = el('div', 'si-live-grip');
    // (the width it was dragged to, before the edge says how wide it is)
    try { const w = localStorage.getItem('si.livePreviewWidth'); if (w) this.pane.style.setProperty('--si-live-w', w); } catch { /* (default) */ }
    // (what app.css leaves the preview: the SI page keeps 380px beside the list, however wide this was dragged)
    const liveWidth = (px: number): number => {
      const pane = paneRoomOf(this.pane), tree = this.pane.querySelector('.si-tree')?.getBoundingClientRect().width ?? 0;
      const room = pane ? Math.max(240, pane - tree - 380) : 900;
      return Math.round(Math.max(240, Math.min(Math.min(900, room), px)));
    };
    this.liveEdge = paneEdge({
      // (the preview itself: the pane has the Reviewing Pane's width beside it while that is open)
      grip, pane: wrap, name: 'Live Preview',
      width: () => { const w = parseFloat(this.pane.style.getPropertyValue('--si-live-w')); return Number.isFinite(w) && w > 0 ? w : null; },
      shown: () => wrap.getBoundingClientRect().width || 400,
      held: liveWidth,
      set: (px, how) => {
        if (px === null) this.pane.style.removeProperty('--si-live-w'); else this.pane.style.setProperty('--si-live-w', `${px}px`);
        if (how === 'moving') return;
        if (how === 'ended') { try { localStorage.setItem('si.livePreviewWidth', this.pane.style.getPropertyValue('--si-live-w')); } catch { /* (not kept) */ } }
        this.live.view?.resize();
      },
      // (the SI page hidden: the preview has all the width, nothing to drag)
      isFixed: () => this.pageCollapsed,
    });
    const head = el('div', 'si-live-head');
    const title = el('span', 'si-live-title', 'Live Preview');
    const state = el('span', 'si-live-state muted');
    const btn = (text: string, tip: string, f: () => void): HTMLButtonElement => {
      const b = el('button', 'si-mini si-live-btn', text);
      b.type = 'button';
      b.title = tip;
      b.setAttribute('aria-label', tip);
      b.addEventListener('click', f);
      return b;
    };
    // Synchronous Scrolling (Word's name, View ▸ Window): the page follows the preview as it is scrolled
    try { this.syncScroll = localStorage.getItem('si.syncScrolling') === 'on'; } catch { /* (off) */ }
    const sync = btn('', SYNC_TIP, () => this.setSyncScroll(!this.syncScroll));
    sync.classList.add('si-live-sync');
    sync.innerHTML = SYNC_ICON;
    sync.setAttribute('aria-label', 'Synchronous Scrolling');
    sync.setAttribute('aria-pressed', String(this.syncScroll));
    // (its zoom is the status bar's, at the right end as in every mode: G5-34)
    head.append(title, state, el('span', 'si-live-gap'), sync,
      btn('▸', 'Hide the live preview (Ctrl+Shift+L)', () => this.setLive(false)));
    addInfo(head, 'The whole SI as it prints, with the selected page in view and the rest washed out, updated about a second after each change. Type in it as in Word: a change goes into the field the text came from (one step of Undo), and hovering text lights up its field. Text Chemweave writes is locked: click it to go to its field. Text typed where no field is stays as custom text, marked because no field holds it. The Spectra section shows on its own pages, numbered on from the SI. Preferences ▸ SI Live Preview sets how these are marked.');
    const host = el('div', 'si-live-host');
    const empty = el('div', 'si-live-empty muted');
    // on the divider: hide the SI page (the preview takes its width), or show it again
    const fold = el('button', 'si-page-fold');
    fold.type = 'button';
    fold.addEventListener('click', () => this.setPageCollapsed(!this.pageCollapsed));
    // (View ▸ Ruler, over the pages)
    const ruler = el('div', 'si-ruler');
    ruler.hidden = true;
    // (the Spectra section's preview cut short, or showing every spectrum: said, with the button to switch)
    const notice = el('div', 'si-live-notice');
    notice.hidden = true;
    wrap.append(strip, grip, fold, head, ruler, notice, host, empty);
    wrap.classList.toggle('off', !this.liveOn);
    this.pane.classList.toggle('si-live-off', !this.liveOn);
    return { el: wrap, host, ruler, state, empty, notice, view: null, shown: '' };
  }

  /** Synchronous Scrolling: scrolling the Live Preview to another page of the list chooses that page (remembered on this computer). */
  private syncScroll = false;

  /** The SI page hidden so the Live Preview takes its width (the list stays; remembered on this computer). Shown again while the preview is folded. */
  pageCollapsed = false;

  /** Hide the SI page (the preview takes its width) or show it again: the arrow on the divider. */
  setPageCollapsed(on: boolean, persist = true): void {
    this.pageCollapsed = on;
    if (persist) try { localStorage.setItem('si.pageCollapsed', on ? 'on' : 'off'); } catch { /* (not kept) */ }
    this.pane.classList.toggle('si-page-off', on);
    if (this.ribbon) this.viewState();
    // (nothing to move with the page hidden: the edge says why, and takes no key press, paneEdge)
    const grip = this.live.el.querySelector<HTMLElement>('.si-live-grip');
    if (grip) {
      grip.title = on ? 'The Live Preview has the whole width while the SI page is hidden' : grip.dataset.tip ?? '';
      // (a screen reader is told as the edge is fixed, not only when it is pressed)
      if (on) grip.setAttribute('aria-disabled', 'true'); else grip.removeAttribute('aria-disabled');
    }
    this.edgesNow();
    const b = this.live.el.querySelector<HTMLButtonElement>('.si-page-fold');
    if (b) {
      const tip = on ? 'Show the SI page' : 'Hide the SI page so the Live Preview fills the width';
      b.title = tip;
      b.setAttribute('aria-label', on ? 'Show the SI page' : 'Hide the SI page');
      b.innerHTML = `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="${on ? 'M3.5 1.5L7 5L3.5 8.5' : 'M6.5 1.5L3 5L6.5 8.5'}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    }
    this.live.view?.resize();
  }

  private setSyncScroll(on: boolean): void {
    this.syncScroll = on;
    try { localStorage.setItem('si.syncScrolling', on ? 'on' : 'off'); } catch { /* (not kept) */ }
    this.live.el.querySelector('.si-live-sync')?.setAttribute('aria-pressed', String(on));
  }

  /**
   * The person stopped scrolling the Live Preview: with Synchronous Scrolling on, the page it rests
   * on is chosen in the list (the preview stays where it was scrolled). Never while a field of the
   * SI page is being typed in or is selected: the page stays with what is being edited.
   */
  private followPreview(): void {
    const pv = this.preview;
    if (!this.syncScroll || !pv || !this.project || !this.liveOn || this.liveTarget()?.kind !== 'whole') return;
    // (a page chosen another way that the preview hasn't shown yet: it stays chosen)
    if (pv.focusedNode !== this.liveNode()) return;
    // a field being typed in or selected (the SI page's, or the ribbon's for its table or figure)
    const a = document.activeElement;
    if (a instanceof HTMLElement && a !== pv.input && (this.pane.contains(a) || this.ribbon.contains(a))) {
      const field = a.isContentEditable || a instanceof HTMLTextAreaElement || a instanceof HTMLSelectElement
        || (a instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(a.type));
      if (field) return;
    }
    const node = pv.nodeToFollow();
    if (!node || !this.nodeExists(node)) return;
    pv.followed(node);
    this.pickFromPreview(node);
  }

  // ---------------------------------------------------------------- Synchronous Scrolling on the SI page

  /** The SI's own pages in the list's order (the cover, sections, scheme pages, compounds, spectra pages), with what the barrier's hint calls them. */
  private pageOrder: { sel: Pick; key: string; label: string }[] = [];
  private barrier = freshBarrier();
  private barrierHint: HTMLElement | null = null;
  private barrierHide = 0;
  /** When the person last scrolled the SI page (wheel, touch, keys, its scrollbar held), told from it scrolling by itself. */
  private pageUserAt = -Infinity;
  private pagePressed = false;
  private pageAlignQueued = false;
  private pinQueued = false;
  private touchY: number | null = null;

  /**
   * Synchronous Scrolling on the SI page: scrolling it keeps the preview on the same field, and
   * scrolling on past its end (or above its start) meets a soft barrier; pushing through opens the
   * next (or previous) page, each page staying its own.
   */
  private wirePageScroll(): void {
    const pg = this.page;
    const user = (): void => { this.pageUserAt = performance.now(); };
    pg.addEventListener('wheel', (e) => {
      // (Ctrl+wheel zooms; a wheel a box inside the page took for itself)
      if (e.ctrlKey || e.metaKey || e.defaultPrevented) return;
      user();
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      this.pageEdgeScroll(wheelPixels(e.deltaY, e.deltaMode, pg.clientHeight), e.target);
    }, { passive: true });
    pg.addEventListener('touchstart', (e) => { user(); this.touchY = e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
    pg.addEventListener('touchmove', (e) => {
      user();
      if (this.touchY === null || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      // (the finger moving up scrolls down)
      this.pageEdgeScroll(this.touchY - y, e.target);
      this.touchY = y;
    }, { passive: true });
    pg.addEventListener('touchend', () => { this.touchY = null; }, { passive: true });
    pg.addEventListener('keydown', (e) => { if (['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(e.key)) user(); });
    pg.addEventListener('pointerdown', (e) => { if (e.button === 0) { this.pagePressed = true; user(); } });
    const up = (): void => { this.pagePressed = false; };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    pg.addEventListener('scroll', () => this.pinHeadsSoon(), { passive: true });
    pg.addEventListener('scroll', () => {
      const now = performance.now();
      if (!this.pagePressed && now - this.pageUserAt > 300) return;
      this.pageUserAt = now;
      if (this.pageAlignQueued) return;
      this.pageAlignQueued = true;
      requestAnimationFrame(() => { this.pageAlignQueued = false; this.alignPreviewToPage(); });
    }, { passive: true });
  }

  /** Whether an element inside the SI page (a text box, a list) between `t` and the page can still scroll `dy`'s way itself. */
  private innerScrolls(t: EventTarget | null, dy: number): boolean {
    for (let e = t instanceof Element ? t : null; e && e !== this.page; e = e.parentElement) {
      if (!(e instanceof HTMLElement) || e.scrollHeight <= e.clientHeight + 1) continue;
      const oy = getComputedStyle(e).overflowY;
      if (oy !== 'auto' && oy !== 'scroll') continue;
      if (dy > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 1 : e.scrollTop > 0) return true;
    }
    return false;
  }

  /** A scroll of the SI page (`dy` pixels, + down): at its edge, the soft barrier to the next page. */
  private pageEdgeScroll(dy: number, target: EventTarget | null): void {
    const pg = this.page;
    // (only with the preview shown: its header holds the Synchronous Scrolling button that turns this off)
    const dir: 1 | -1 = dy > 0 ? 1 : -1;
    const atEdge = dir > 0 ? pg.scrollTop + pg.clientHeight >= pg.scrollHeight - 1 : pg.scrollTop <= 0;
    const on = atEdge && this.syncScroll && this.liveOn && !this.live.el.classList.contains('off') && !!this.project && !this.innerScrolls(target, dy);
    const next = on ? neighbourPage(this.pageOrder, (x) => x.key, JSON.stringify(this.pick), dir) : null;
    const step = pushBarrier(this.barrier, dy, performance.now(), on && atEdge, !!next);
    if (!step || !next || step.shut) { this.showBarrier(null); return; }
    if (!step.through) { this.showBarrier({ dir, label: next.label, progress: step.progress }); return; }
    this.showBarrier(null);
    this.go(next.sel);
    // (the new page from its top going down, from its end going up; its row in the list in view)
    pg.scrollTop = dir > 0 ? 0 : pg.scrollHeight;
    this.tree.querySelector<HTMLElement>('.si-row.on')?.scrollIntoView({ block: 'nearest' });
  }

  /** The barrier's hint at the SI page's bottom (or top): where pushing on goes, and how far through (null: hidden). */
  private showBarrier(h: { dir: 1 | -1; label: string; progress: number } | null): void {
    clearTimeout(this.barrierHide);
    if (!h) { if (this.barrierHint) this.barrierHint.hidden = true; return; }
    let b = this.barrierHint;
    if (!b) {
      b = this.barrierHint = el('div', 'si-barrier');
      b.setAttribute('role', 'status');
      b.append(el('span', 'si-barrier-text'), el('span', 'si-barrier-fill'));
      this.pane.append(b);
    }
    const pg = this.page;
    b.hidden = false;
    b.classList.toggle('up', h.dir < 0);
    b.style.left = `${pg.offsetLeft}px`;
    b.style.width = `${pg.clientWidth}px`;
    b.style.top = h.dir > 0 ? `${pg.offsetTop + pg.clientHeight - b.offsetHeight}px` : `${pg.offsetTop}px`;
    b.querySelector('.si-barrier-text')!.textContent = `${h.dir > 0 ? '↓ Keep scrolling for the next page' : '↑ Keep scrolling for the page before'}: ${h.label}`;
    (b.querySelector('.si-barrier-fill') as HTMLElement).style.width = `${Math.round(Math.min(1, h.progress) * 100)}%`;
    // (scrolling stopped short: the barrier closes again)
    this.barrierHide = window.setTimeout(() => { this.barrier = freshBarrier(); if (this.barrierHint) this.barrierHint.hidden = true; }, 900);
  }

  /**
   * The SI page scrolled by the person: with Synchronous Scrolling on, the preview is scrolled so
   * the field at the page's reading line is at the same height in it (the page's top: the page's
   * own top in the preview).
   */
  /** When a table or figure picked on the SI page last brought the preview to it. */
  private pickedAt = -Infinity;

  private alignPreviewToPage(): void {
    const pv = this.preview;
    if (!this.syncScroll || !pv || !this.liveOn || this.liveTarget()?.kind !== 'whole') return;
    if (pv.focusedNode !== this.liveNode()) return;
    if (performance.now() - this.pickedAt < PICK_HOLD) return;
    const pg = this.page;
    if (pg.scrollTop <= 0) { pv.revealFocus(); return; }
    // (a fixed reading line a third of the way down: the preview never jumps as the page starts to
    // move; the preview keeps the page's own text in view, so a short page doesn't drag the page before into it)
    const k = 0.3;
    const line = pg.getBoundingClientRect().top + pg.clientHeight * k;
    // (the tables and figures under a section's text too, by their captions: else the section's text,
    // above them, would be the field followed, and the preview would stay at the section's top)
    const fields = [...pg.querySelectorAll<HTMLElement>(`.si-field[data-key], [data-src], ${OBJECT_CARDS}`)];
    if (!fields.length) return;
    let start = fields.findIndex((f) => f.getBoundingClientRect().bottom >= line);
    // (past the last field, as at the page's end: the last one)
    if (start < 0) start = fields.length - 1;
    // (the first few fields from there with text in the preview: an empty field prints nothing)
    for (const f of fields.slice(start, start + 8)) {
      const mark = objectMarkOf(f);
      // (a figure's caption lower down: its picture is above it)
      if (mark) { if (pv.alignMark(mark, f.dataset.figure ? Math.max(k, FIGURE_AT) : k)) return; continue; }
      const src = this.sourceOfElement(f);
      if (src && pv.alignSource(src, k)) return;
    }
  }

  /** Whether a page of the whole SI is still in the project (the preview can be a compile behind). */
  private nodeExists(node: string): boolean {
    const p = this.project;
    if (!p) return false;
    const [kind, id] = node.split(':');
    if (kind === 'project') return true;
    if (kind === 'compound') return p.compounds.some((c) => c.id === id);
    if (kind === 'section' && [...p.anchored.values()].some((l) => l.some((s) => s.id === id))) return true;
    let found = false;
    const walk = (list: SiSection[]): void => {
      for (const s of list) {
        if (found) return;
        if (kind === 'section' && s.id === id) found = true;
        if (kind === 'scheme' && s.type === 'data' && s.items.some((it) => it.kind === 'scheme' && it.id === id)) found = true;
        walk(s.children);
      }
    };
    walk(p.sections);
    return found;
  }

  /** A page of the list chosen from the preview (text clicked, or scrolled to): the preview stays where it is. */
  private pickFromPreview(node: string): void {
    const [kind, id] = node.split(':');
    const pick: Pick | null = kind === 'compound' ? { kind: 'compound', id } : kind === 'scheme' ? { kind: 'scheme', id } : kind === 'section' ? { kind: 'section', id } : kind === 'project' ? { kind: 'project' } : null;
    if (pick && JSON.stringify(pick) !== JSON.stringify(this.pick)) { this.liveStay = true; this.go(pick); }
  }

  /** The list's edge, for the widths it reads out when the window or the Live Preview changes what there is room for. */
  private treeEdge: { refresh(): void } | null = null;
  /** The Live Preview's edge, for the same reason. */
  private liveEdge: { refresh(): void } | null = null;
  /** Say the widths of both edges again: the window, the Reviewing Pane or a fold changed what there is room for. */
  private edgesNow(): void { this.treeEdge?.refresh(); this.liveEdge?.refresh(); }
  /** The border between the tree and the page: dragged or moved with the keys to make the tree wider or narrower (remembered on this computer). */
  private treeGrip(): HTMLElement {
    const grip = el('div', 'si-tree-grip');
    // (the width it was left at, before the edge says how wide the list is)
    try { const w = localStorage.getItem('si.treeWidth'); if (w) this.pane.style.setProperty('--si-tree-w', w); } catch { /* (standard width) */ }
    this.treeEdge = paneEdge({
      grip, pane: this.tree, side: 'left', name: 'list of sections and compounds',
      width: () => { const w = parseFloat(this.pane.style.getPropertyValue('--si-tree-w')); return Number.isFinite(w) && w > 0 ? w : null; },
      shown: () => this.tree.getBoundingClientRect().width || 260,
      // (what app.css leaves the list: the page keeps 380 px beside it, and the preview 240)
      held: (px) => {
        const pane = paneRoomOf(this.pane), room = pane ? Math.max(160, pane - (this.liveShut ? 402 : 620)) : 640;
        return Math.round(Math.max(160, Math.min(Math.min(640, room), px)));
      },
      set: (px, how) => {
        if (px === null) this.pane.style.removeProperty('--si-tree-w'); else this.pane.style.setProperty('--si-tree-w', `${px}px`);
        grip.classList.toggle('on', how === 'moving');
        if (how === 'moving') return;
        // (Home and a double-click give it the usual width again, which is not a width to remember)
        if (how === 'ended') try { if (px === null) localStorage.removeItem('si.treeWidth'); else localStorage.setItem('si.treeWidth', `${px}px`); } catch { /* (not kept) */ }
        this.live.view?.resize();
      },
    });
    return grip;
  }

  private zoomBar: StatusZoom | null = null;
  /** The Live Preview is folded to its strip: by hand, or on a page it has nothing to show for. */
  private get liveShut(): boolean { return this.pane.classList.contains('si-live-off'); }
  /** DocView's 100% (its ACTUAL; doc-view itself loads only with the preview). */
  private static readonly ACTUAL = 96 / 72;
  /** The preview's zoom when it last showed. */
  private zoomShown = SiMode.ACTUAL;

  /** The status bar's zoom slider, percent and Page Width at its right end, as in the other
   *  modes (G5-34): they zoom the Live Preview, and are dimmed while it is hidden. */
  private showZoom(on: boolean): void {
    if (!this.zoomBar) {
      const side = document.querySelector('#status-side');
      if (!side || !on) return;
      this.zoomBar = statusZoom({
        // (folded, the preview has no width of its own to fit: the zoom it had while it showed)
        get: () => { if (!this.liveShut) this.zoomShown = this.live.view?.zoom ?? SiMode.ACTUAL; return (this.zoomShown / SiMode.ACTUAL) * 100; },
        set: (pct) => { const v = this.live.view; if (v) { v.setZoom((pct / 100) * SiMode.ACTUAL); v.redraw(); } },
        fit: { label: 'Page Width', icon: FIT_WIDTH_ICON, run: () => { this.live.view?.fitWidth(); this.live.view?.redraw(); } },
        refocus: () => { /* (the typing stays where it was) */ },
        min: 20, max: 300,
      });
      this.zoomBar.el.id = 'si-statusbar';
      this.zoomBar.el.classList.add('si-only');
      side.before(this.zoomBar.el);
    }
    this.zoomBar.el.hidden = !on;
    const live = on && this.liveOn && !this.liveShut && !!this.live.view;
    this.zoomBar.el.classList.toggle('si-zoom-off', !live);
    for (const b of this.zoomBar.el.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')) {
      b.disabled = !live;
      b.title = live ? b.getAttribute('aria-label') ?? '' : 'Zoom: show the Live Preview to zoom it (Ctrl+Shift+L)';
    }
    if (live) this.zoomBar.show();
  }

  /** The live preview was opened by hand on a page it has nothing to show for (it stays open there). */
  private liveAsked = false;

  /**
   * The preview folds to its strip by itself on a page it has nothing to show for (the Dashboard,
   * the Warnings, the References…), so that page gets the width, and opens again on the next page
   * it has; folding it by hand (▸, Ctrl+Shift+L) is what is remembered.
   */
  private liveIdle(): void {
    const idle = this.liveOn && !!this.project && !this.liveAsked && !this.liveTarget();
    const shut = !this.liveOn || idle;
    const was = this.liveShut;
    this.live.el.classList.toggle('off', shut);
    this.pane.classList.toggle('si-live-off', shut);
    if (shut !== was) this.showZoom(!!this.tab);
  }

  /** Ctrl+Shift+L and View ▸ Live Preview: hidden when it shows, shown when it doesn't (folded on a page with nothing to preview, too). */
  private toggleLive(): void { this.setLive(this.live.el.classList.contains('off')); }

  /** Show or fold the live preview (remembered on this computer). */
  private setLive(on: boolean): void {
    this.liveOn = on;
    try { localStorage.setItem('si.livePreview', on ? 'on' : 'off'); } catch { /* (not kept) */ }
    this.live.el.classList.toggle('off', !on);
    this.pane.classList.toggle('si-live-off', !on);
    // (the list has room for more, or less, with the preview folded away)
    this.edgesNow();
    // (shown by hand: it stays open on this page, even one it has nothing to show for)
    this.liveAsked = on;
    for (const b of this.ribbon.querySelectorAll('[data-si="live-preview"]')) b.setAttribute('aria-pressed', String(on));
    if (on) { this.live.shown = ''; this.liveSoon(0); }
    this.showZoom(!!this.tab);
    this.viewState();
    this.fontState();
  }

  /**
   * What the live preview shows for the selected page: the whole SI but its spectra (the page
   * chosen in view, the rest washed out), or, on a Spectra page, those spectra as a document of
   * their own, its page numbers going on from the SI's; null for a page it doesn't show (the
   * Dashboard, the lists).
   */
  private liveTarget(): SiPreviewTarget | null {
    const p = this.project!;
    const pick = this.pick;
    if (pick.kind === 'compound') return p.compounds.some((x) => x.id === pick.id) ? { kind: 'whole' } : null;
    if (pick.kind === 'scheme' || pick.kind === 'project') return { kind: 'whole' };
    if (pick.kind === 'section') {
      // (an X-ray structure printed under its compound is in the whole SI too)
      const s = [...p.sections, ...[...p.anchored.values()].flat()].find((x) => x.id === pick.id);
      return !s ? null : s.type === 'spectra' ? { kind: 'section', id: s.id, ...(this.spectraAllFor?.project === p && this.spectraAllFor.id === s.id ? { all: true } : {}) } : { kind: 'whole' };
    }
    if (pick.kind === 'spectra') return p.compounds.some((c) => c.id === pick.id) ? { kind: 'spectra', id: pick.id } : null;
    return null;
  }

  /** The page of the whole SI the selected page is (a block of the source map). */
  private liveNode(): string | null {
    const pick = this.pick;
    if (pick.kind === 'compound') return `compound:${pick.id}`;
    if (pick.kind === 'scheme') return `scheme:${pick.id}`;
    if (pick.kind === 'section') return `section:${pick.id}`;
    if (pick.kind === 'project') return 'project';
    return null;
  }

  /**
   * A change to a project's folder was written down (a step of Undo ended, or one was put back):
   * the live preview follows it, whichever page or window made it (the front matter, a table, a
   * figure, the Project Settings window, Undo and Redo).
   */
  folderChanged(folder: unknown): void {
    if (this.project && this.project.folder === folder) this.liveSoon(300);
  }

  /** The SI changed since the preview was compiled (a page chosen in the list only moves the preview). */
  private liveDirty = true;
  /** The next update comes from a click in the preview: it isn't scrolled to the page's top. */
  private liveStay = false;
  /** The number of the last page before the Spectra section, as last laid out (null: not since a change): the spectra's go on from it. */
  private wholeLast: number | null = null;
  /** How many pages the whole SI prints, as last counted (null: not since a change). */
  private wholeCount: number | null = null;
  /** Changes the preview had to show so far (a page number worked out before the last one isn't kept). */
  private liveChanges = 0;
  /** The pages of each PDF spectrum, by its bytes' fingerprint (counted once). */
  private pdfCounts = new Map<string, Promise<number | null>>();

  /** Update the live preview in `ms` (edits close together make one update); `dirty`: something changed, compile again. */
  private liveSoon(ms = 1000, dirty = true): void {
    if (dirty) { this.liveDirty = true; this.wholeLast = this.wholeCount = null; this.liveChanges++; }
    // (every spectrum read again: changes close together wait for one another a little longer)
    if (dirty && this.spectraAllFor && ms > 0) ms = Math.max(ms, 2500);
    if (!this.liveOn || !this.project) return;
    clearTimeout(this.liveTimer);
    this.liveTimer = window.setTimeout(() => void this.liveUpdate(), ms);
  }

  /** What compiling for the preview needs (`allPages`: a PDF's every page, as Compile prints it; else `most`, or the first). */
  private liveHost(most: number): Parameters<typeof compileSi>[1] {
    return {
      contentsOf: (m) => this.host.contentsOf(m), sizeOf: (c) => this.host.sizeOf(c), facts: (ms) => this.cachedFacts(ms),
      // (kept for the next update: the preview compiles often)
      pdfPages: (b, n) => import('../render/pdf-page').then((m) => m.pdfPagesKept(b, n ?? most)),
      contentBox: (src) => import('../render/pdf-page').then((m) => m.pictureContentBox(src)),
      inkMap: (src) => import('../render/pdf-page').then((m) => m.pictureInkMap(src)),
      editPicture: (name, b, e) => import('./si-crop').then((m) => m.editedPicture(name, b, e)),
      cellWidths: (d, t) => import('../document/fit-columns').then((m) => m.measuredCellWidths(d, t)),
      counts: {
        pages: (b) => import('../render/pdf-page').then((m) => m.pdfPageStandIns(b)),
        laid: async (d, para) => pagesTo(await this.laidPages(d), para),
      },
    };
  }

  private async liveUpdate(): Promise<void> {
    if (this.liveBusy) { this.liveAgain = true; return; }
    const p = this.project;
    if (!p || !this.liveOn) return;
    // (Preview All Spectra lasts while its Spectra section stays chosen, however another page was chosen)
    const pk = this.pick;
    if (this.spectraAllFor && !(this.spectraAllFor.project === p && pk.kind === 'section' && pk.id === this.spectraAllFor.id)) this.spectraAllFor = null;
    const target = this.liveTarget();
    const L = this.live;
    const key = JSON.stringify(target);
    // (the bar over the Spectra section's preview only while it is shown: painted again once compiled)
    if (target?.kind !== 'section') L.notice.hidden = true;
    else for (const b of L.notice.querySelectorAll('button')) b.disabled = true;
    if (!target) {
      L.notice.hidden = true;
      L.shown = '';
      L.host.hidden = true;
      L.empty.hidden = false;
      L.empty.textContent = 'This page has no live preview.';
      L.state.textContent = '';
      return;
    }
    // (another page of the whole SI chosen, nothing changed: the preview only moves to it)
    const stay = this.liveStay;
    this.liveStay = false;
    if (target.kind === 'whole' && L.shown === key && !this.liveDirty && this.preview) {
      // (shown again after an empty Spectra page hid it: the preview still holds the whole SI)
      L.host.hidden = false;
      L.empty.hidden = true;
      L.empty.textContent = '';
      this.preview.setFocus(this.liveNode(), !stay);
      return;
    }
    this.liveBusy = true;
    this.liveDirty = false;
    L.state.textContent = 'Updating…';
    L.state.title = '';
    try {
      // (which of the preview's typing this compile has: what was written before it reads the folder)
      const gen = this.preview?.generation;
      // (the saves on their way land first: the preview reads the folder)
      await this.pendingOf(p);
      if (this.project !== p) return;
      const spectra = target.kind !== 'whole';
      // (the whole SI shows a PDF's every page, as Compile does; the spectra their first pages, or all of one compound's)
      // (Preview All Spectra: every page of every file, as Compile prints them)
      const all = target.kind === 'section' && !!target.all;
      const got = await compileSi(p, this.liveHost(spectra && !all ? SPECTRA_PREVIEW_PAGES : 0), target);
      if (this.project !== p) return;
      let doc: DocText = { ...got.doc, drawingStyle: { ...this.host.siStyle() } };
      if (spectra) {
        // (their page numbers go on from the SI's last page, and from the spectra before them)
        const last = await this.wholeLastPage(p);
        const before = target.kind === 'spectra' ? await spectraPagesBefore(p, this.liveHost(1), target.id, (_f, b) => this.pdfCount(b), last === 0) : 0;
        if (this.project !== p) return;
        if (last !== null) doc = { ...doc, hf: { ...doc.hf, start: last + 1 + before } };
        // ("S4 of S12": the whole SI's pages, not only the ones shown)
        if (writesPageCount(doc)) {
          const total = await this.wholePages(p);
          doc = withPageCount(doc, total, (await this.laidPages(doc)).pages.length);
          if (this.project !== p) return;
        }
      }
      // (for the page still chosen: one chosen while this compiled has its own update coming)
      if (JSON.stringify(this.liveTarget()) === key) this.spectraNotice(target, got.spectraShown);
      const blank = !doc.runs.some((r) => r.text.trim()) && !Object.keys(doc.objects).length;
      L.host.hidden = blank;
      L.empty.hidden = !blank;
      L.empty.textContent = !blank ? '' : spectra ? 'No spectra yet: add them in each compound’s Spectra field.' : 'Nothing to show yet.';
      // (nothing shown: the next page chosen compiles again, rather than showing what the preview held before)
      if (blank) L.shown = '';
      // the flags and comments, as cards beside the pages (Review ▸ Show Comments; resolved ones with Show Resolved)
      const flags = { anchors: new Map<number, string>(), labels: new Map<number, string>() };
      if (!spectra && !blank) doc = addFlagComments(doc, got.sources, got.blocks, p, { withResolved: SiMode.showResolved, anchors: flags.anchors, raw: true, labels: flags.labels });
      if (!blank) {
        const pv = await this.livePreview();
        // (typing in the other project's text, still being saved there: this one is shown after it)
        if (!pv.holds(p)) { L.host.hidden = true; await pv.flush().catch(() => {}); }
        if (this.project !== p) return;
        L.host.hidden = false;
        const ro = p.readOnly;
        pv.show({
          compiled: { ...got, doc }, flags, key, owner: p, editable: !spectra && !ro, gen, keepSpace: spectra,
          why: ro ? 'This SI project is open read-only.' : 'The spectra pages can’t be typed into: choose a page that isn’t a spectrum to type in the preview.',
        });
        pv.setFocus(spectra ? null : this.liveNode(), L.shown !== key && !stay);
        // (a comment just added: its card opened, once this compile has it)
        if (this.pendingFlag && [...flags.anchors.values()].includes(this.pendingFlag)) { pv.showFlag(this.pendingFlag); this.pendingFlag = null; }
        L.shown = key;
        // (the other project's text is still there, its typing not saved yet: tried again)
        if (!pv.holds(p)) { L.shown = ''; L.host.hidden = true; L.empty.hidden = false; L.empty.textContent = 'Updating…'; this.liveSoon(2000); }
        this.showZoom(!!this.tab);
      }
      const n = got.notes.length;
      const flagged = got.custom.length;
      const lost = got.custom.filter((x) => !x.anchored).length;
      const bits = [n ? `${n} note${n === 1 ? '' : 's'}` : '', flagged ? `${flagged} piece${flagged === 1 ? '' : 's'} of custom text${lost ? ` (${lost} moved)` : ''}` : ''].filter(Boolean);
      L.state.textContent = ['Up to date', ...bits].join(' · ');
      L.state.title = [...got.notes, ...(lost ? [`${lost} piece${lost === 1 ? '' : 's'} of text you typed in the preview lost the field ${lost === 1 ? 'it' : 'they'} followed and ${lost === 1 ? 'is' : 'are'} at the end of the SI now (flagged).`] : [])].join('\n');
    } catch (e) {
      L.state.textContent = '⚠ Not updated';
      L.notice.hidden = true;
      L.state.title = e instanceof Error ? e.message : String(e);
      // (nothing of this project was shown yet: the other project's pages stay hidden)
      if (this.project === p && (L.host.hidden || (this.preview && !this.preview.holds(p)))) { L.host.hidden = true; L.empty.hidden = false; L.empty.textContent = 'The preview could not be made.'; }
      // (what is shown is out of date: the next page chosen compiles again, not only moves over the old one)
      this.liveDirty = true;
      L.shown = '';
    } finally {
      this.liveBusy = false;
      if (this.liveAgain) { this.liveAgain = false; this.liveSoon(0, false); }
    }
  }

  /**
   * The bar over the Spectra section's preview: it shows only the first spectra (Preview All
   * Spectra shows them all, which may be slow), or it shows them all (Show First Spectra goes back).
   */
  private spectraNotice(target: SiPreviewTarget, shown: number | undefined): void {
    const n = this.live.notice;
    const all = target.kind === 'section' && !!target.all;
    n.hidden = shown === undefined && !all;
    if (n.hidden || target.kind !== 'section') return;
    n.replaceChildren();
    const b = el('button', 'si-btn', all ? 'Show First Spectra' : 'Preview All Spectra');
    b.type = 'button';
    b.title = all ? 'Show only the first spectra, so the preview updates quickly again' : 'Show every spectrum (may be slow)';
    b.addEventListener('click', () => void (async () => {
      // (asked first: every spectrum read and drawn again after each change may be slow)
      const proj = this.project;
      if (!all && await askChoice('Preview All Spectra?', 'Every spectrum is re-read and redrawn after each change, which may be slow with many spectra. Compile always prints all spectra regardless of what the preview shows.',
        [{ value: 'all', label: 'Preview All Spectra', primary: true }, { value: 'cancel', label: 'Cancel', focus: true }], 'cancel') !== 'all') return;
      // (only for the Spectra section, of the same project, still chosen: a bar left from a page just changed does nothing)
      const pk = this.pick;
      if (!this.project || this.project !== proj || pk.kind !== 'section' || pk.id !== target.id) return;
      this.spectraAllFor = all ? null : { project: this.project, id: target.id };
      this.liveSoon(0);
    })());
    const text = el('span', 'si-live-notice-text', all ? 'All spectra shown. Updates may be slow.' : `First ${shown} ${shown === 1 ? 'spectrum' : 'spectra'} shown. Previewing all may be slow.`);
    n.append(text, b);
    addInfo(n, all ? 'Every spectrum is re-read and redrawn after each change, which may be slow with many spectra. Click Show First Spectra or select another page to return to fast preview mode.'
      : 'The preview shows only the first few spectra for faster updates; Compile always prints all spectra. Preview All Spectra shows every spectrum, which may be slow because all spectra are redrawn after each change. It stays on until you select another page.');
  }

  /** The number of the last page before the Spectra section (laid out again when the SI changed since). */
  private async wholeLastPage(p: SiProject): Promise<number | null> {
    return this.wholeLast ?? this.counted(p, lastPageBeforeSpectra, (n) => { this.wholeLast = n; });
  }

  /** How many pages the whole SI prints (counted again when the SI changed since). */
  private async wholePages(p: SiProject): Promise<number> {
    return this.wholeCount ?? this.counted(p, siPageCount, (n) => { this.wholeCount = n; });
  }

  /** What `count` finds in the SI laid out, kept (`keep`) when nothing changed meanwhile. */
  private async counted<T>(p: SiProject, count: (p: SiProject, host: CompileHost, laid: Laid) => Promise<T>, keep: (n: T) => void): Promise<T> {
    const changes = this.liveChanges;
    const n = await count(p, this.liveHost(0), (d) => this.laidPages(d));
    if (changes === this.liveChanges && this.project === p) keep(n);
    return n;
  }

  /** A compiled document laid out in the SI's drawing style. */
  private async laidPages(d: DocText): Promise<LaidDoc> {
    const { DocFile } = await import('../document/doc-file');
    return new DocFile({ ...d, drawingStyle: { ...this.host.siStyle() } }).layout();
  }

  /** A PDF's number of pages (counted once for each file's bytes). */
  private pdfCount(bytes: Uint8Array): Promise<number | null> {
    return import('../render/pdf-page').then((m) => {
      const k = `${bytes.length}:${m.fingerprint(bytes)}`;
      let got = this.pdfCounts.get(k);
      if (!got) {
        got = m.openPdf(bytes).then((r) => { const n = r?.count ?? null; r?.close(); return n; }, () => null);
        this.pdfCounts.set(k, got);
      }
      return got;
    });
  }

  /** The structures' facts, read once for each structure (the preview compiles often). */
  private async cachedFacts(ms: string[]): Promise<(MolFacts | null)[]> {
    const todo = [...new Set(ms.filter((m) => m && !this.facts.has(m)))];
    if (todo.length) await this.fetchFacts(todo);
    return ms.map((m) => (m ? this.facts.get(m) ?? null : null));
  }

  private preview: SiPreview | null = null;

  /** Pictures in drawings finished loading: the Live Preview is laid out again with them. */
  picturesLoaded(): void { this.preview?.picturesLoaded(); }

  /** R/S and E/Z labels are known: the scheme shown is drawn again with them, and the Live Preview when it was laid out without (`seen`). */
  labelsCame(seen: boolean): void {
    if (seen) this.preview?.picturesLoaded();
    void this.schemePage?.drawPreview().catch(() => {});
  }

  /**
   * A table's column border dragged in the Live Preview (every column's new width, points), or
   * double-clicked (that column fits its text again): the table's file changed, as one step of
   * Undo, the SI page drawn again with it. A change that changes nothing makes no step.
   */
  private async resizeColumns(p: SiProject, ref: SiTableRef, change: { widths: number[]; shift?: { col: number; by: number } } | { fit: number }): Promise<void> {
    if (p !== this.project) return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    const s = p.sections.find((x) => x.folder === ref.folder);
    if (!s) { this.host.flash('This table can’t be resized here: change its column widths on its section’s page (Table Layout ▸ Width).'); return; }
    // (what is being typed in the table on the SI page is saved first, then read back with the new widths)
    await this.commitAll();
    // (another project's tab shown meanwhile: this change is not made under that one's Undo and queue)
    if (p !== this.project) return;
    const apply = (t: Json): void => {
      // (the border's move on the table as it is now: a drag made before the Preview was drawn from the one before leaves that one's widths)
      if ('widths' in change) { if (change.shift) { const { col, by } = change.shift; const shown = change.widths.slice(); shown[col] -= by; if (col + 1 < shown.length) shown[col + 1] += by; moveColumnBorder(t, shown, col, by, this.tableTextWidth(s)); } else setColumnWidthsCm(t, change.widths.map((w) => w / PT_PER_CM)); }
      else setColumnWidthCm(t, change.fit, null, this.tableTextWidth(s));
    };
    const now = await p.readTable(s, ref.id);
    if (p !== this.project) return;
    if (now) {
      const was = JSON.stringify(now);
      apply(now);
      if (JSON.stringify(now) === was) {
        if (!('widths' in change)) this.host.flash('This column already fits its text.');
        return;
      }
    }
    await this.act(async () => {
      await p.changeTable(s, ref.id, apply);
    }, true, undefined, undefined, 'widths' in change ? 'Column Width' : 'AutoFit Column');
  }

  /** The preview pane's document (made the first time it shows: doc-view loads only with it). */
  private async livePreview(): Promise<SiPreview> {
    if (this.preview) return this.preview;
    const { SiPreview } = await import('./si-preview');
    if (this.preview) return this.preview;
    const asProject = (owner: unknown): SiProject => owner as SiProject;
    this.preview = new SiPreview(this.live.host, {
      flash: (m, ms) => this.host.flash(m, ms),
      copyRefused: () => !!this.host.copyRefused?.(),
      // (the page of text clicked in the preview: the preview stays where it is)
      pick: (node) => this.pickFromPreview(node),
      hoverSource: (src) => this.lightOnPage(src),
      goToSource: (src) => this.goToSource(src),
      labelOf: (src) => this.sourceLabel(src),
      // (read before what was typed is written: one that can't be read leaves the change out of a save made now)
      read: async (src, owner) => { try { return (await sourceAccess(asProject(owner), src)?.read()) ?? null; } catch (e) { this.kept(asProject(owner)).failed++; throw stillToSave(e); } },
      write: async (src, text, owner, was) => {
        const p = asProject(owner);
        const a = sourceAccess(p, src);
        if (!a) throw new Error('The field is gone (deleted, or taken back by Undo).');
        // (one step of Undo; the SI page drawn again with the field's new value)
        const c = parseSrc(src)?.owner === 'c' ? p.compounds.find((x) => x.id === parseSrc(src)!.id) : undefined;
        let done = false;
        const save = async (): Promise<void> => { await a.write(text, was); done = true; };
        this.triedAgain.set(save, null);
        if (p !== this.project) await this.change(p, 'Edit in Live Preview', save).catch((e) => { throw stillToSave(e); });
        else await this.act(save, true, c);
        // (act says what went wrong and goes on: the preview must not take the text for saved; on a full disk or a locked file
        // it keeps what was typed, and tries again)
        const later = this.triedAgain.get(save);
        if (later) throw later;
        if (!done) throw Object.assign(new Error('Not saved'), { name: 'SaidAlready' });
      },
      writeCustom: async (f, owner, label) => {
        const p = asProject(owner);
        let done = false;
        const save = async (): Promise<void> => {
          await p.folder.writeText(CUSTOM_TEXT_FILE, customTextJson(f(await readCustomTextToChange(p.folder))));
          done = true;
        };
        this.triedAgain.set(save, null);
        if (p !== this.project) await this.change(p, label ?? 'Type in Live Preview', save).catch((e) => { throw stillToSave(e); });
        else await this.act(save, false, undefined, undefined, label ?? 'Type in Live Preview');
        const later = this.triedAgain.get(save);
        if (later) throw later;
        if (!done) throw Object.assign(new Error('Not saved'), { name: 'SaidAlready' });
      },
      writeFormat: async (fields, change, owner, what = 'Format') => {
        const p = asProject(owner);
        let done = false;
        const save = async (): Promise<void> => {
          // (everything read first: a file that can't be read, or a field changed since, writes nothing)
          const file = change ? await readPreviewFormatFileToChange(p.folder) : null;
          const items = file && change ? change(file.items) : null;
          const access = fields.map((x) => ({ x, a: sourceAccess(p, x.src) }));
          for (const { a, x } of access) {
            if (!a) throw new Error('The field is gone (deleted, or taken back by Undo).');
            if ((await a.read()) !== x.from) throw new Error(what === 'Replace' ? 'The text changed in the meantime. Run Find again and retry Replace.' : 'The text changed while it was being formatted. Select it and try again.');
          }
          for (const { a, x } of access) await a!.write(x.text, x.from);
          if (items) await p.folder.writeText(PREVIEW_FORMAT_FILE, previewFormatsJson(items, file?.version));
          done = true;
        };
        const label = what === 'Replace' ? 'Replace in Live Preview' : what === 'Format' ? 'Format in Live Preview' : what;
        if (p !== this.project) await this.change(p, label.endsWith('in Live Preview') ? label : `${label} in Live Preview`, save);
        // (Undo names the command: Bullets, Change Case, Paste…)
        else await this.act(save, fields.length > 0, undefined, undefined, label);
        // (the reason was said)
        if (!done) throw Object.assign(new Error('Not saved'), { name: 'SaidAlready' });
      },
      flag: (anchor, change) => this.flagChange(anchor, change),
      people: () => this.project?.people ?? [],
      undo: (redo) => void this.undo(redo),
      oneStep: async (label, owner, f) => {
        // (the steps the writes inside make are part of this one; it waits for an Undo under way, as every step does)
        const j = journalOf(asProject(owner).folder);
        await (j ? j.step(label, f) : f());
      },
      refresh: () => this.liveSoon(0),
      structureChosen: (id) => this.structureChosen(id),
      structureMenu: (id, x, y) => this.structureMenu(id, x, y),
      editStructure: (id) => { const c = this.project?.compounds.find((k) => structureKey(k.id) === id); if (c) this.editStructure(c); },
      linkPlaces: () => this.linkPlaces(),
      resizeColumns: (table, change, owner) => void this.resizeColumns(asProject(owner), table, change),
      readFormats: (owner) => readPreviewFormats(asProject(owner).folder),
    });
    this.live.view = this.preview.view;
    // (Table Layout ▸ View Gridlines: faint lines on the tables' edges with no border)
    this.preview.view.gridlines = this.gridlines;
    this.preview.onPainting = (on) => { for (const b of this.ribbon.querySelectorAll('[data-si-paint]')) b.setAttribute('aria-pressed', String(on)); };
    this.preview.onScrollSettled = () => this.followPreview();
    this.preview.onCaret = () => this.previewParaState();
    const pv = this.preview;
    // (scrolled or zoomed: the ruler drawn again once a frame)
    pv.onView = () => { if (!this.rulerFrame) this.rulerFrame = requestAnimationFrame(() => { this.rulerFrame = 0; this.ruler?.update(); }); };
    this.ruler = new Ruler(this.live.ruler, {
      geometry: () => {
        const g = pv.rulerGeometry();
        const o = this.rulerPending, sel = pv.selectedParaRange();
        if (!g || !o) return g;
        // (a change the preview shows by now, or another paragraph: built on what shows)
        if (!sel || sel[0] !== o.para || Object.entries(o.patch).every(([k, v]) => JSON.stringify(g.para[k as keyof ParaStyle]) === JSON.stringify(v))) { this.rulerPending = null; return g; }
        return { ...g, para: { ...g.para, ...o.patch } };
      },
      setParas: (patch, what) => {
        const sel = pv.selectedParaRange();
        if (sel) this.rulerPending = { para: sel[0], patch: { ...(this.rulerPending?.para === sel[0] ? this.rulerPending.patch : {}), ...patch } };
        this.ruler?.update();
        void this.previewParas(pv, patch, what === 'tabs' ? 'Tabs' : 'Indent').then((ok) => { if (!ok) { this.rulerPending = null; this.ruler?.update(); } });
      },
      focus: () => pv.input.focus(),
    });
    this.ruler.shown = siPreviewPrefs.ruler;
    // (the status bar's zoom percent follows a zoom the preview made itself: Page Width kept as the pane is resized)
    const resized = this.preview.view.onResize;
    this.preview.view.onResize = () => { resized(); this.zoomBar?.show(); };
    // (Preferences ▸ SI Live Preview: drawn again in the look chosen)
    siPreviewPrefs.changed = () => this.preview?.applyPrefs();
    this.wirePageLinks();
    this.viewState();
    return this.preview;
  }

  /** The name of what makes a stretch of the preview, as the SI page shows it ("HRMS", "Yield"). */
  private sourceLabel(src: string): string {
    const s = parseSrc(src);
    if (!s) return 'custom text';
    if (s.owner === 'c') {
      const c = this.project?.compounds.find((x) => x.id === s.id);
      const def = fieldDef((c && fieldsOf(c).find((e) => e.key === s.field)) || { key: s.field });
      const part = def?.parts?.find((x) => x.key === s.path);
      return def ? (part?.label && (def.parts?.length ?? 0) > 1 ? `${def.label} (${part.label})` : def.label) : s.field;
    }
    if (s.owner === 's' && s.field === 'caption') return s.path.startsWith('figure:') ? 'the figure’s caption' : 'the table’s caption';
    if (s.owner === 's') return 'the section’s text';
    if (s.owner === 'g') return 'the general procedure’s text';
    if (s.field === 'settings') return 'the title (Project Settings)';
    return s.field === 'cover' ? 'the cover page’s extra text' : textBlockName(this.project?.settings ?? {});
  }

  /** Go to the field that makes some text: its page chosen, the field brought into view and lit up. */
  private goToSource(src: string): void {
    const s = parseSrc(src);
    if (!s) return;
    // (the field is on the SI page: shown again if it was hidden)
    if (this.pageCollapsed) this.setPageCollapsed(false);
    if (s.owner === 'c') this.go({ kind: 'compound', id: s.id });
    else if (s.owner === 's' || s.owner === 'g') this.go({ kind: 'section', id: s.id.split('/')[0] });
    else if (s.field === 'settings') { void this.run('project-settings'); return; }
    else this.go({ kind: 'project' });
    const row = this.pageElementOf(src);
    if (!row) return;
    row.scrollIntoView({ block: 'nearest' });
    row.classList.add('si-linked', 'si-linked-go');
    window.setTimeout(() => row.classList.remove('si-linked-go'), 1200);
    row.querySelector<HTMLElement>('input, select, [contenteditable="true"]')?.focus({ preventScroll: true });
  }

  /** The SI page's element for a source: a field's row (or its part), or a text box. */
  private pageElementOf(src: string): HTMLElement | null {
    const s = parseSrc(src);
    if (!s) return null;
    const own = this.page.querySelector<HTMLElement>(`[data-src="${CSS.escape(src)}"]`);
    if (own) return own;
    if (s.owner !== 'c' || this.currentCompound()?.id !== s.id) return null;
    const row = this.page.querySelector<HTMLElement>(`.si-field[data-key="${CSS.escape(s.field)}"]`);
    return (s.path && row?.querySelector<HTMLElement>(`[data-part="${CSS.escape(s.path)}"]`)) || row;
  }

  /** Light up the SI page's field a stretch of the preview came from (null: none). */
  private lightOnPage(src: string | null): void {
    for (const x of this.page.querySelectorAll('.si-linked')) x.classList.remove('si-linked');
    if (!src) return;
    const e = this.pageElementOf(src);
    e?.classList.add('si-linked');
    if (e?.classList.contains('si-part')) e.closest('.si-field')?.classList.add('si-linked');
  }

  /** The source a field of the SI page makes (hovered or typed in), to light up its text in the preview. */
  private sourceOfElement(t: EventTarget | null): string | null {
    const e = t instanceof Element ? t : null;
    if (!e || !this.page.contains(e)) return null;
    const own = e.closest<HTMLElement>('[data-src]');
    if (own) return own.dataset.src!;
    const c = this.currentCompound();
    const row = e.closest<HTMLElement>('.si-field[data-key]');
    if (!c || !row?.dataset.key) return null;
    const part = e.closest<HTMLElement>('[data-part]')?.dataset.part;
    return compoundSrc(c.id, row.dataset.key, part ?? '');
  }

  /** The SI page's fields, hovered or typed in, light up their text in the preview (once, when it is first made). */
  private wirePageLinks(): void {
    let typed: string | null = null;
    let lastCard: string | null = null;
    this.page.addEventListener('pointerover', (e) => this.preview?.lightField(this.sourceOfElement(e.target) ?? typed));
    this.page.addEventListener('pointerleave', () => this.preview?.lightField(typed));
    this.page.addEventListener('focusin', (e) => {
      typed = this.sourceOfElement(e.target);
      this.preview?.lightField(typed, true);
      // a table's cell or a figure picked: the preview brought to its caption (a table's at the top
      // of the window, under it; a figure's lower down, the picture being above its caption)
      const card = e.target instanceof Element && this.page.contains(e.target) ? e.target.closest<HTMLElement>(OBJECT_CARDS) : null;
      const mark = card ? objectMarkOf(card) : null;
      // (once as it is picked: moving from cell to cell in it leaves the preview where it is)
      // (kept only when it was brought into view: a preview off, or a compile behind, tries again on the next cell)
      if (!mark) lastCard = null;
      else if (mark !== lastCard && this.liveOn && this.preview?.alignMark(mark, card!.dataset.figure ? FIGURE_AT : 0.12)) {
        lastCard = mark;
        // (the SI page scrolling the cell into view just after is not followed back to the reading line)
        this.pickedAt = performance.now();
      }
    });
    this.page.addEventListener('focusout', (e) => {
      typed = null;
      this.preview?.lightField(null);
      // (picked again after the focus went elsewhere, it is brought into view again)
      // (the ribbon used, another window, the preview clicked: picked again, it stays where the person left it)
      const next = e.relatedTarget instanceof Element && this.page.contains(e.relatedTarget) ? e.relatedTarget : null;
      const to = next?.closest<HTMLElement>(OBJECT_CARDS) ?? null;
      if (next && (!to || objectMarkOf(to) !== lastCard)) lastCard = null;
    });
  }

  // ---------------------------------------------------------------- HRMS report files (§13n.3)

  /** A report file larger than this is not copied into the project (it would have to be held in memory whole). */
  private static readonly MAX_REPORT_COPY_BYTES = 1024 * 1024 * 1024;

  /** Each report file being read, by its path (each is read once at a time). */
  private reportData = new Map<string, Promise<ReportData>>();
  /** Each compound's value for Found from its reports, once worked out (for the "differs" warning). */
  private reportMatches = new Map<string, Match | null>();

  // (of the project given, whichever tab shows by then: a save made as a tab is left finishes in the background)
  private readReportFile(c: SiCompound, file: string, p: SiProject): Promise<ReportData> {
    const path = [c.folder, HRMS_DIR, file].filter(Boolean).join('/'), kept = this.kept(p).reportData;
    let got = kept.get(path);
    if (!got) {
      // (read once while it is being read; remembered by readReportFile until the file changes)
      const dir = [c.folder, HRMS_DIR].filter(Boolean).join('/');
      got = readReportFile(p.folder, dir, file, async (b) => (await import('../render/pdf-page')).pdfText(b));
      kept.set(path, got);
      void got.finally(() => { if (kept.get(path) === got) kept.delete(path); });
    }
    return got;
  }

  /** Whether the compound's structure has been read (or it has none). */
  private factsReady(c: SiCompound, p: SiProject): boolean {
    if (!p.hasStructure(c)) return true;
    const mol = this.kept(p).mols.get(c.id);
    return mol !== undefined && this.facts.has(mol);
  }

  /** The reports' value for the Found box (null: none close enough, or no expected m/z); undefined while the structure is still being read. */
  private async reportMatch(c: SiCompound, p: SiProject): Promise<Match | null | undefined> {
    const items = reportItems(c);
    if (!items.length) return null;
    if (!this.factsReady(c, p)) return undefined;
    const v = valuesOf(c).hrms;
    const value = v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
    // (its adduct isn't decided: nothing to compare with yet, and no reason to clear a value)
    if (!hrmsAdduct(value)) return undefined;
    let peaks: Peak[] | null = null, charge = 0;
    try {
      charge = parseAdduct(hrmsAdduct(value) || '[M+H]+').charge;
      const sp = hrmsSpecies(this.factsOf(c, p), value);
      peaks = sp ? hrmsCalc(sp.info, hrmsAdduct(value), '', hrmsTolerance(p.settings)).peaks : null;
    } catch (e) { if (!(e instanceof ChemError)) throw e; }
    if (!peaks?.length) {
      // (its structure could not be read, or the chemistry engine gave nothing for it: no reason to clear a value)
      const mol = p.hasStructure(c) ? this.kept(p).mols.get(c.id) : null;
      return mol === '' || (mol && (this.factsFailed.has(mol) || this.facts.get(mol)?.error)) ? undefined : null;
    }
    // (readReportFile holds only so much of them at once)
    const reports = await Promise.all(items.map((i) => this.readReportFile(c, String(i.file), p)));
    return chooseMatch(withFilledFrom(reports, value), peaks, hrmsTolerance(p.settings), charge);
  }

  /** Fill the Found box from the reports when it is empty (updateFound; in the stored value, not saved). Whether the value changed. */
  private async syncFound(c: SiCompound, p: SiProject): Promise<boolean> {
    const v = valuesOf(c).hrms;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    const value = v as Json;
    if (!reportItems(c).length && !(FOUND_FROM_KEY in value)) return false;
    const m = await this.reportMatch(c, p);
    if (m === undefined) return false;
    this.kept(p).reportMatches.set(c.id, m);
    const before = JSON.stringify(value);
    updateFound(value, m);
    return JSON.stringify(value) !== before;
  }

  /** The Found box filled from the reports (syncFound), and saved; put back as it was when that can't be saved. */
  private async saveFound(c: SiCompound, p: SiProject): Promise<void> {
    const keys = ['found', FOUND_FROM_KEY], value = (): Json => (valuesOf(c).hrms ?? {}) as Json;
    const was = { ...value() };
    if (!(await this.syncFound(c, p))) return;
    const filled = { ...value() };
    try { await p.saveCompound(c); } catch (e) {
      const now = value();
      // (not what the other program saved, when that is why, nor what was typed since)
      if (!(e instanceof ChangedOutsideError)) for (const k of keys) if (JSON.stringify(now[k]) === JSON.stringify(filled[k])) { if (k in was) now[k] = was[k]; else delete now[k]; }
      throw e;
    }
  }

  /** Under the HRMS boxes: the instrument's report files, what was read from each, and whether they print. */
  private reportsBox(c: SiCompound): HTMLElement {
    const p = this.project!;
    const box = el('div', 'si-reports');
    box.tabIndex = 0;
    box.title = 'Drag report files here, or click and press Ctrl+V to paste copied files';
    const items = reportItems(c);
    const head = el('div', 'si-reports-head');
    head.append(el('span', 'si-plabel', 'Report files'));
    addInfo(head, 'The files the instrument software made: a PDF report, CSV/TXT or Excel peak list, mzML/mzXML/mzData, MGF, JCAMP-DX, netCDF, a picture, or the raw data. A copy is kept in the compound’s hrms folder. An instrument’s data file (mzML, mzXML, mzData, MGF, JCAMP-DX or netCDF) fills the Found box from its peaks when that is empty. The values a PDF, text or table report gives are listed under the boxes, with the line each one is from: click Use to put one in the Found box. A value you type or choose is never changed.');
    box.append(head);
    if (!items.length) box.append(el('div', 'muted si-reports-empty', 'None yet: Insert ▸ HRMS Report, or drag files here.'));
    for (const it of items) {
      const file = String(it.file);
      const row = el('div', 'si-report');
      const name = el('span', 'si-report-name', file);
      name.title = file;
      const what = el('span', 'si-report-what muted', 'Reading…');
      void this.readReportFile(c, file, p).then((d) => {
        what.textContent = d.message;
        what.title = d.message;
        what.classList.toggle('si-bad', !d.readable || !d.mz.length);
        if (!d.readable && /not found|missing/i.test(d.message)) name.textContent = `⚠ ${file} (missing)`;
      });
      const rm = el('button', 'si-x', '✕');
      rm.type = 'button';
      rm.title = 'Remove (moves it to the project Trash)';
      rm.disabled = p.readOnly;
      rm.addEventListener('click', () => {
        this.reportData.delete([c.folder, HRMS_DIR, file].filter(Boolean).join('/'));
        void this.act(() => p.removeHrmsReport(c, file, async () => { reportRemoved((valuesOf(c).hrms ?? {}) as Json, file); await this.syncFound(c, p); }));
      });
      row.append(name, what, rm);
      box.append(row);
    }
    if (items.length) {
      const pr = el('label', 'si-part si-reports-print');
      pr.append(el('span', 'si-plabel', 'Print in the SI'));
      const sel = el('select');
      const spectra = p.sections.find((s) => s.type === 'spectra') ?? null;
      const on = sectionDefaults(spectra, p.settings).hrms_reports;
      sel.append(new Option(`As the Spectra section says (${on ? 'print' : 'don’t print'})`, ''), new Option('Print them', 'yes'), new Option('Don’t print them', 'no'));
      const own = (valuesOf(c).hrms as Json | undefined)?.[PRINT_KEY];
      sel.value = own === true ? 'yes' : own === false ? 'no' : '';
      sel.disabled = p.readOnly;
      sel.title = 'Printed in the Spectra section, in its sub-section “HRMS reports” after all the spectra. The Spectra section’s page sets this for every compound (off unless you turn it on).';
      sel.addEventListener('change', () => void this.act(() => p.setHrmsPrint(c, sel.value === 'yes' ? true : sel.value === 'no' ? false : null), false));
      pr.append(sel);
      box.append(pr);
    }
    box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); box.classList.add('si-drop'); } });
    box.addEventListener('dragleave', () => box.classList.remove('si-drop'));
    box.addEventListener('drop', (e) => {
      box.classList.remove('si-drop');
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      markFilesTaken(e);
      void this.addReports(c, files);
    });
    box.addEventListener('paste', (e) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void this.addReports(c, files);
    });
    return box;
  }

  /** Store additional files and folders: each stored file with its note; drag files here, or Ctrl+V files copied in File Explorer or Finder. */
  private storedBox(c: SiCompound): HTMLElement {
    const p = this.project!;
    const box = el('div', 'si-reports si-stored');
    box.tabIndex = 0;
    box.title = 'Drag files here, or click and press Ctrl+V to paste copied files';
    const v = valuesOf(c).private_files;
    const items = (Array.isArray(v) ? v : []).filter((i): i is Json => !!i && typeof i === 'object' && !Array.isArray(i));
    if (!items.length) box.append(el('div', 'muted si-reports-empty', 'None yet: Insert ▸ Stored Files…, or drag files here.'));
    for (const it of items) {
      const file = partText(it.file);
      const row = el('div', 'si-report');
      const name = el('span', 'si-report-name', it.kind === 'folder' ? `${file}/` : file);
      name.dataset.ownNames = '';
      name.title = it.kind === 'folder' ? `Folder: ${file}` : file;
      void p.folder.exists(`${c.folder}/${PRIVATE_DIR}/${file}`).then((there) => { if (!there) { name.textContent = `⚠ ${file} (missing)`; name.classList.add('si-bad'); } }, () => {});
      const note = el('input');
      note.value = partText(it.note);
      note.placeholder = 'Note';
      note.setAttribute('aria-label', `Note for ${file}`);
      note.disabled = p.readOnly;
      this.bind(note, () => void this.act(() => p.setPrivateNote(c, file, note.value.trim()), false, c));
      const rm = el('button', 'si-x', '✕');
      rm.type = 'button';
      rm.title = 'Remove (moves it to the project Trash)';
      rm.disabled = p.readOnly;
      rm.addEventListener('click', () => void this.act(() => p.removePrivateItem(c, file)));
      row.append(name, note, rm);
      box.append(row);
    }
    box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); box.classList.add('si-drop'); } });
    box.addEventListener('dragleave', () => box.classList.remove('si-drop'));
    box.addEventListener('drop', (e) => {
      box.classList.remove('si-drop');
      const files = [...(e.dataTransfer?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      markFilesTaken(e);
      void this.addStored(c, files);
    });
    box.addEventListener('paste', (e) => {
      if ((e.target as HTMLElement).closest('input, select, textarea')) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (!files.length) return;
      e.preventDefault();
      void this.addStored(c, files);
    });
    return box;
  }

  /** Copy files into the compound's private/ folder and list them under Store additional files and folders (never printed). */
  private async addStored(c: SiCompound, files: (File | { name: string; bytes: Uint8Array })[]): Promise<void> {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This project is open read-only.'); return; }
    const sizeOf = (f: File | { name: string; bytes: Uint8Array }): number => (f instanceof File ? f.size : f.bytes.length);
    const tooLarge = files.filter((f) => sizeOf(f) > SiMode.MAX_REPORT_COPY_BYTES);
    if (tooLarge.length) this.host.flash(`${tooLarge.map((f) => `${f.name} (${(sizeOf(f) / 1e9).toFixed(1)} GB)`).join(', ')}: too large to copy into the project, so not added.`, 10000);
    const todo = files.filter((f) => sizeOf(f) <= SiMode.MAX_REPORT_COPY_BYTES);
    if (!todo.length) return;
    const failed: string[] = [];
    await this.act(async () => {
      if (!fieldKeys(c).includes('private_files')) await p.addField(c, { key: 'private_files' });
      // (one file at a time, so that only one is in memory)
      for (const f of todo) {
        let bytes: Uint8Array;
        try { bytes = f instanceof File ? new Uint8Array(await f.arrayBuffer()) : f.bytes; } catch (e) { failed.push(`${f.name} (${dropFailureReason(e)})`); continue; }
        await p.addPrivateFile(c, f.name, bytes);
      }
    });
    if (failed.length) this.host.flash(notAdded(failed), 10000);
  }

  /** Copy report files into the compound's hrms folder and list them; Found is filled from them when it is empty. */
  private async addReports(c: SiCompound, files: (File | { name: string; bytes: Uint8Array })[]): Promise<void> {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This project is open read-only.'); return; }
    // (one file at a time, so that only one is in memory; one too large to copy is left out with a note)
    const sizeOf = (f: File | { name: string; bytes: Uint8Array }): number => (f instanceof File ? f.size : f.bytes.length);
    const tooLarge = files.filter((f) => sizeOf(f) > SiMode.MAX_REPORT_COPY_BYTES);
    if (tooLarge.length) this.host.flash(`${tooLarge.map((f) => `${f.name} (${(sizeOf(f) / 1e9).toFixed(1)} GB)`).join(', ')}: too large to copy into the project, so not added. Keep the raw data where it is, and add a report exported from the instrument software (PDF or CSV) instead.`, 10000);
    const todo = files.filter((f) => sizeOf(f) <= SiMode.MAX_REPORT_COPY_BYTES);
    if (!todo.length) return;
    const big = todo.filter((f) => sizeOf(f) > MAX_REPORT_BYTES && !vendorRawKind(f.name));
    if (big.length) this.host.flash(`${big.map((f) => f.name).join(', ')}: kept, but too large to read numbers from.`, 6000);
    const failed: string[] = [];
    const found = (): string => { const v = valuesOf(c).hrms as Json | undefined; return v && foundIsFromReport(v) ? `${String(v.found)} filled from ${String((v[FOUND_FROM_KEY] as Json).file)}` : ''; };
    const before = found();
    let done = false;
    await this.act(async () => {
      // (the field and the reports are one step of Undo)
      if (!fieldKeys(c).includes('hrms')) await p.addField(c, { key: 'hrms' });
      for (const f of todo) {
        let bytes: Uint8Array;
        try { bytes = f instanceof File ? new Uint8Array(await f.arrayBuffer()) : f.bytes; } catch (e) { failed.push(`${f.name} (${dropFailureReason(e)})`); continue; }
        await p.addHrmsReport(c, f.name, bytes, async () => { await this.syncFound(c, p); });
      }
      done = true;
    });
    // (not when one could not be saved: the reason is on the screen)
    if (!done) return;
    // (one message: the window shows one at a time; and only a value these reports filled in)
    const now = found();
    const said = [
      ...(failed.length ? [notAdded(failed)] : []),
      ...(now && now !== before ? [`Found m/z ${now}.`] : []),
      ...(!partText((valuesOf(c).hrms as Json | undefined)?.found).trim() && this.kept(p).reportMatches.get(c.id)?.candidates?.length ? ['Choose the found m/z from the values listed under the HRMS boxes.'] : []),
    ];
    if (said.length) this.host.flash(said.join(' '), failed.length ? 10000 : undefined);
  }

  /** The fill of a compound's Found box that could not be saved (its value and the reports' match), and when that was: not tried again at once until one of them changes. */
  private readonly fillFailed = new WeakMap<SiCompound, { fill: string; at: number }>();

  /** The found-m/z note and the "differs" warning, once the reports are read; fills Found when it should be. */
  private paintReports(c: SiCompound): void {
    const p = this.project!;
    const note = this.page.querySelector<HTMLElement>('.si-found-note'), picks = this.page.querySelector<HTMLElement>('.si-found-picks');
    if (!note) return;
    if (!reportItems(c).length) { note.hidden = true; if (picks) picks.hidden = true; this.reportMatches.delete(c.id); return; }
    const shownFor = this.pick;
    void this.reportMatch(c, p).then(async (m) => {
      if (m === undefined || this.project !== p || this.pick !== shownFor) return;
      const before = this.reportMatches.get(c.id);
      this.reportMatches.set(c.id, m);
      const value = (valuesOf(c).hrms ?? {}) as Json;
      // filled again when the structure, adduct or M changed (or a file came back from the Trash)
      // (not straight after an Undo or Redo, which would put back the fill it took back, and Undo never get past it)
      const j = journalOf(p.folder);
      const undone = !!j && this.kept(p).undone.get(c.id) === j.written;
      // (nor one that could not be saved a moment ago: the save's end draws this again, and the same fill would be tried without end; later it is tried again)
      const fill = JSON.stringify([value, m]), tried = this.fillFailed.get(c), waits = tried?.fill === fill && Date.now() - tried.at < FILL_AGAIN;
      if (!p.readOnly && !undone && !waits && updateFound(structuredClone(value), m)) {
        // (in place: the page's fields, perhaps being typed in, are not made again)
        await this.act(async () => {
          this.fillFailed.set(c, { fill, at: Infinity });
          // (the wait starts when the save has failed: one that fails slowly would be tried without end)
          try { await this.saveFound(c, p); } catch (e) {
            this.fillFailed.set(c, { fill, at: Date.now() });
            // (nobody asked for this one: made again later, it never goes over what another program has there)
            if (e instanceof ChangedOutsideError) p.asking(e);
            throw e;
          }
          this.fillFailed.delete(c);
        }, false, c, undefined, 'Edit', c.folder);
        return;
      }
      if ((before?.file ?? null) !== (m?.file ?? null) || before?.mz !== m?.mz || before === undefined) { this.check(); this.paintWarnings(); return; }
      const fin = this.page.querySelector<HTMLInputElement>('input[aria-label="HRMS Found m/z"]');
      // (shown as saved: cleared or typed over after it, that is a change again)
      if (fin && document.activeElement !== fin) this.showSaved(fin, partText(value.found));
      const tol = hrmsTolerance(p.settings);
      let text = '';
      const from = foundIsFromReport(value) ? String((value[FOUND_FROM_KEY] as Json).file) : null, kept = keptCandidate(value, m), picked = foundIsPicked(value);
      if (from !== null && !kept) text = `Found m/z ${picked ? 'chosen ' : ''}from the report ${from}, which doesn’t give it for this ion as it is now read. The value is kept: check it.`;
      else if (from !== null && kept?.unsure && !picked) text = `Found m/z from the report ${from}, which doesn’t say that it was measured: it may be the calculated value.`;
      else if (from !== null) text = `Found m/z ${picked ? 'chosen ' : ''}from the report ${from}; type over it to use a different value.`;
      else if (!m) text = `No m/z within ±${tol} ppm of the expected ion was found in the report files.`;
      else {
        const found = parseNumber(partText(value.found));
        if (found === null) text = m.candidates?.length ? '' : `The reports give ${m.mz.toFixed(4)} (${m.file}).`;
        else if (m.unsure) text = `Your value; the report ${m.file} gives ${m.mz.toFixed(4)}, which may be the calculated value.`;
        else text = Math.abs(((found - m.mz) / m.mz) * 1e6) > tol ? `Your value is kept; the report ${m.file} gives ${m.mz.toFixed(4)}.` : `Your value; the report ${m.file} gives ${m.mz.toFixed(4)}.`;
      }
      note.textContent = text;
      note.hidden = !text;
      if (picks) this.paintPicks(c, picks, [...(m && !m.ask && !m.unsure ? [m] : []), ...m?.candidates ?? []].filter((k, i, all) => formatMz(k.mz) !== partText(value.found).trim() && all.findIndex((x) => x.file === k.file && x.mz === k.mz) === i));
    });
  }

  /** The values the reports give for the ion, each with a button that puts it in the Found box, its error, and the line and file it is from. */
  private paintPicks(c: SiCompound, box: HTMLElement, list: readonly Candidate[]): void {
    const p = this.project!;
    box.hidden = !list.length;
    box.replaceChildren(...list.map((k) => {
      const row = el('div', 'si-found-pick'), mz = formatMz(k.mz), use = el('button', 'si-link', `Use ${mz}`);
      use.type = 'button';
      use.disabled = p.readOnly;
      use.addEventListener('click', () => void this.act(async () => {
        const v = structuredClone((valuesOf(c).hrms ?? {}) as Json);
        pickFound(v, k);
        await p.setValue(c, 'hrms', v);
      }, false, c));
      const ppm = `${k.ppm < 0 ? '\u2212' : '+'}${Math.abs(k.ppm).toFixed(1)} ppm`, line = k.line ? `${k.line.head ? `${k.line.head}: ` : ''}${k.line.row}` : '';
      const what = el('span', 'si-report-what muted', [ppm, k.file, ...(k.calls ? ['the report seems to call it calculated'] : k.unsure ? ['may be the calculated value'] : []), ...(line ? [`\u201c${line}\u201d`] : [])].join(' \u00b7 '));
      row.append(use, what);
      return row;
    }));
  }

  // ---------------------------------------------------------------- the Warnings page

  // ---------------------------------------------------------------- dashboards

  /** Draws the dashboard shown again in place (once the structures are read), without the rest of the page. */
  private dashRedraw: (() => void) | null = null;

  private dashFacts(): DashboardFacts {
    const p = this.project!;
    const sub = (t: string): string => t.replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]);
    return {
      idOf: (c) => this.idOf(c),
      warnings: (c) => this.activeWarnings(c),
      label: this.label,
      formula: (c) => {
        if (!p.hasStructure(c)) return null;
        const f = this.factsOf(c);
        return f ? { formula: sub(f.info?.formula ?? ''), generic: f.generic } : { formula: '', generic: [] };
      },
      hrmsPpm: (c) => { try { return compoundHrms(p, c, this.factsOf(c))[0]?.ppm ?? null; } catch { return null; } },
    };
  }

  /** What the Dashboard tab acts on: the project's dashboard, or the Data section shown. */
  private dashTarget(): { scope: Scope; holder: Json; viewKey: string; save: () => Promise<void> } | null {
    const p = this.project;
    if (!p) return null;
    const pick = this.pick;
    if (pick.kind === 'dashboard') return { scope: projectScope(p), holder: p.settings, viewKey: 'project_dashboard', save: () => p.saveSettings() };
    if (pick.kind === 'section') {
      try {
        const s = p.section(pick.id);
        if (s.type === 'data') return { scope: sectionScope(s), holder: s.data, viewKey: 'dashboard', save: () => p.saveSection(s) };
      } catch { /* gone */ }
    }
    return null;
  }

  private gridOptions(scope: Scope, showSection: boolean): GridOptions {
    const p = this.project!;
    return {
      project: p, scope, showSection, rows: buildRows(p, scope, this.dashFacts()), colors: statusColors(p.settings),
      picture: (c) => { const m = this.mols.get(c.id); return m ? this.host.pictureOf(m) : null; },
      open: (c, key) => this.openAt(c, key),
      columns: p.readOnly ? undefined : {
        resize: (key, px) => void this.dashChange((t) => {
          const w = { ...columnWidths(t.scope) };
          if (px === null) delete w[key]; else w[key] = px;
          setView(t.holder, 'widths', w, t.viewKey);
        }, false),
        move: (key, before) => void this.dashChange((t) => setView(t.holder, 'columns', movedColumns(t.scope, key, before), t.viewKey)),
        menu: (key, x, y) => this.columnsMenu(key, x, y),
      },
    };
  }

  /** Change `o` and save it; a save that fails leaves it as it was, so the page shows what is saved and the next save doesn't write this. */
  private async savedOr(o: Json, change: () => void, save: () => Promise<void>): Promise<void> {
    const was = cloneJson(o);
    try { change(); await save(); } catch (e) {
      // (refused over another program's change: what is in memory is that program's now)
      if (!(e instanceof ChangedOutsideError)) putBack(o, was);
      throw e;
    }
  }

  /** A change to the view of the dashboard shown (saved as one step of Undo); `redraw`: its grid is drawn again. */
  private async dashChange(f: (t: NonNullable<ReturnType<SiMode['dashTarget']>>) => void, redraw = true): Promise<void> {
    const t = this.dashTarget();
    if (!t || this.project?.readOnly) return;
    await this.act(() => this.savedOr(t.holder, () => f(t), t.save), false);
    if (redraw) this.dashRedraw?.();
    this.dashShown();
  }

  /** A dashboard header right-clicked: hide that column, show or hide each column, put the widths back. */
  private columnsMenu(key: string, x: number, y: number): void {
    const t = this.dashTarget();
    if (!t) return;
    const base = key.includes(':') ? key.slice(0, key.indexOf(':')) : key;
    const all = availableColumns(t.scope);
    const chosen = chosenColumns(t.scope);
    const hidden = hiddenFixed(t.scope);
    const fixed = (Object.keys(FIXED_COLUMNS) as FixedColumn[]).filter((k) => k !== 'section' || t.viewKey === 'project_dashboard');
    const tick = '✓';
    const showField = (k: string, on: boolean): void => void this.dashChange((tt) => {
      setView(tt.holder, 'columns', on ? withColumn(chosenColumns(tt.scope), k, availableColumns(tt.scope)) : chosenColumns(tt.scope).filter((x) => x !== k), tt.viewKey);
    });
    const showFixed = (k: FixedColumn, on: boolean): void => void this.dashChange((tt) => {
      const h = hiddenFixed(tt.scope);
      if (on) h.delete(k); else h.add(k);
      setView(tt.holder, 'hidden_columns', [...h], tt.viewKey);
    });
    const items: ([string, () => void, boolean?, string?] | null)[] = [];
    const canHide = base !== 'id' && base !== 'name';
    items.push(['Hide This Column', () => { if (fixed.includes(base as FixedColumn)) showFixed(base as FixedColumn, false); else showField(base, false); }, canHide], null);
    const fixedItem = (k: FixedColumn): void => { if (fixed.includes(k)) items.push([FIXED_COLUMNS[k], () => showFixed(k, hidden.has(k)), true, hidden.has(k) ? '' : tick]); };
    fixedItem('structure');
    fixedItem('section');
    for (const k of all) items.push([fieldLabel(t.scope, k), () => showField(k, !chosen.includes(k)), true, chosen.includes(k) ? tick : '']);
    fixedItem('done');
    items.push(null, ['Reset Column Widths', () => void this.dashChange((tt) => { const v = tt.holder[tt.viewKey]; if (v && typeof v === 'object') delete (v as Json).widths; }), Object.keys(columnWidths(t.scope)).length > 0]);
    items.push(['Show All Columns', () => void this.dashChange((tt) => {
      const avail = availableColumns(tt.scope);
      setView(tt.holder, 'columns', avail.reduce((list, k) => withColumn(list, k, avail), chosenColumns(tt.scope)), tt.viewKey);
      const v = tt.holder[tt.viewKey];
      if (v && typeof v === 'object') delete (v as Json).hidden_columns;
    }), chosen.length < all.length || hidden.size > 0]);
    popupMenu(x, y, items);
  }

  private get waitingForFacts(): boolean {
    const p = this.project!;
    return this.kept(p).loading || p.compounds.some((c) => !this.warnings.has(c.id));
  }

  /** The tab of each Data section's page shown (by section id; 'project' for the project's Dashboard), for each project open. */
  private pageTabsOf = new WeakMap<SiProject, Map<string, string>>();
  private get pageTab(): Map<string, string> {
    const p = this.project!;
    let m = this.pageTabsOf.get(p);
    if (!m) { m = new Map(); this.pageTabsOf.set(p, m); }
    return m;
  }

  /** The tabs at the top of a page (a Data section's, the Dashboard's): the one shown, which a click changes. */
  private pageTabs(out: HTMLElement, key: string, tabs: [string, string][]): string {
    const shown = tabs.some(([k]) => k === this.pageTab.get(key)) ? this.pageTab.get(key)! : tabs[0][0];
    const strip = el('div', 'si-pagetabs');
    strip.setAttribute('role', 'tablist');
    for (const [k, label] of tabs) {
      const b = el('button', 'si-pagetab', label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(k === shown));
      b.dataset.tab = k;
      // (one tab in the Tab order, the one shown; ← and → go to the others, as tabs do)
      b.tabIndex = k === shown ? 0 : -1;
      b.addEventListener('click', () => { if (k === shown) return; this.pageTab.set(key, k); this.shownKey = ''; this.refresh(); this.page.querySelector<HTMLElement>(`.si-pagetab[data-tab="${k}"]`)?.focus(); });
      b.addEventListener('keydown', (e) => {
        const at = tabs.findIndex(([x]) => x === k);
        const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -2;
        if (to === -2) return;
        e.preventDefault();
        const next = tabs[(to + tabs.length) % tabs.length][0];
        strip.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.click();
      });
      strip.append(b);
    }
    out.append(strip);
    return shown;
  }

  /** What the tooltip on a compound's ID or name shows: its structure, ID and name. */
  private structureTip(id: string): MentionInfo | null {
    const p = this.project;
    const c = p?.compounds.find((x) => x.id === id);
    if (!p || !c) return null;
    // (drawn when it shows, in the project's style as it is now, as the pages draw it)
    const mol = this.mols.get(c.id);
    const svg = mol ? this.host.pictureOf(mol) : null;
    const note = svg ? undefined : p.hasStructure(c) && !mol ? 'Loading structure…' : 'No structure';
    return { label: this.idOf(c), name: compoundName(c), svg, note };
  }

  /** The column headers of the dashboard shown follow the page as it scrolls (once it is laid out). */
  private pinHeadsSoon(): void {
    if (this.pinQueued) return;
    this.pinQueued = true;
    requestAnimationFrame(() => { this.pinQueued = false; pinDashHeads(this.page); });
  }

  /**
   * The ID Table tab: these Data sections' ID tables (every one on the Dashboard's tab). Each
   * change is saved as it is made, as one step of Undo; the page is not drawn again for it.
   */
  private idTablePanel(out: HTMLElement, sections: SiSection[]): void {
    const p = this.project!;
    const card = el('div', 'si-card');
    const h = el('h3', 'si-sub', sections.length === 1 ? 'ID Table' : 'ID Tables');
    addInfo(h, 'Row 1 is the first compound’s ID, row 2 the second’s, and so on: moving compounds renumbers them. Drag a row’s handle (or Alt+↑ and Alt+↓) to give its ID to another row; Insert Row and Delete Row move the IDs under the selected row. A Manual ID on a compound replaces its ID but still uses up its row. Rest the mouse on a name to see the structure.');
    card.append(h);
    if (!sections.length) {
      card.append(el('p', 'muted si-note', 'No Data sections yet: New Section ▸ Data section makes one.'));
      out.append(card);
      return;
    }
    const groups: IdGroup[] = sections.map((s) => {
      const cs = compoundsOf(s);
      return {
        title: sections.length > 1 ? sectionPath(p, s) : '',
        ids: idTableOf(s).slice(),
        who: cs.map((c) => `${compoundName(c) || 'unnamed compound'}${idOverride(c) ? ` (Manual ID ${idOverride(c)})` : ''}`),
        compounds: cs.map((c) => c.id),
        warn: (i) => this.report?.tableWarnings.get(cellKey(s.id, i)) ?? '',
      };
    });
    // (what each table is saved as now: only a table that changed is written)
    const tidy = (ids: string[]): string[] => { const t = ids.map((x) => x.trim()); while (t.length && !t[t.length - 1]) t.pop(); return t; };
    const saved = groups.map((g) => tidy(g.ids));
    const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((x, j) => x === b[j]);
    // eslint-disable-next-line prefer-const
    let body: ReturnType<typeof idTableBody>;
    body = idTableBody(groups, {
      // (as it is when a row is used: the project can become read-only while the page is open)
      get readOnly() { return p.readOnly; },
      onChange: (tables) => {
        const changed = sections.map((s, i) => [s.id, i, tables[i]] as const).filter(([, i, ids]) => !same(saved[i], ids));
        if (!changed.length) return;
        for (const [, i, ids] of changed) saved[i] = ids;
        // (then the warnings of the IDs as saved now)
        void this.act(async () => { for (const [id, , ids] of changed) await p.setIdTable(id, ids); }, false, undefined, undefined, 'ID Table').then(() => body.repaint());
      },
    });
    // (an ID typed but not yet left is saved with everything else: a save, a compile)
    this.flushers.push(body.flush);
    card.append(body.el);
    out.append(card);
  }

  /** The Default Fields tab of a Data section: each change saved as it is made, as one step of Undo. */
  private fieldsPanel(out: HTMLElement, s: SiSection): void {
    const p = this.project!;
    const card = el('div', 'si-card');
    const h = el('h3', 'si-sub', 'Default Fields');
    addInfo(h, 'The fields a new compound page of this section gets, in this order (▲ and ▼). Use by default: new pages get it. Required: it counts toward a page being complete. Insert ▸ Field… adds a field to one compound; Project ▸ Apply Section Fields gives these to the compounds already there.');
    card.append(h);
    const body = fieldsBody(defaultFieldsOf(s), {
      spare: spareFieldsOf(s.data),
      readOnly: !!p.readOnly,
      addCustom: (have) => this.askCustomField(have.map((e) => e.key), have.map((e) => e.custom?.label ?? '')),
      onChange: (entries, spare) => void this.act(() => p.setDefaultFields(s.id, entries, spare), false, undefined, undefined, 'Default Fields'),
    });
    card.append(body.el);
    out.append(card);
  }

  /** The Default Fields tab of the Dashboard: the list new Data sections start with, and a button to give it to every one. */
  private projectFieldsPanel(out: HTMLElement): void {
    const p = this.project!;
    const card = el('div', 'si-card');
    const h = el('h3', 'si-sub', 'Default Fields of New Data Sections');
    addInfo(h, 'The fields a new Data section starts with, in this order; each section keeps its own list after that (its Default Fields tab). Use by default: new compound pages get it. Required: it counts toward a page being complete. Apply to Every Data Section gives this list to the sections already there.');
    card.append(h);
    const body = fieldsBody(projectDefaultFieldsOf(p.settings), {
      spare: spareFieldsOf(p.settings),
      readOnly: !!p.readOnly,
      addCustom: (have) => this.askCustomField(have.map((e) => e.key), have.map((e) => e.custom?.label ?? '')),
      onChange: (entries, spare) => void this.act(() => p.setProjectDefaultFields(entries, false, spare), false, undefined, undefined, 'Default Fields'),
      applyAll: (entries) => {
        if (!p.dataSections.length) { this.host.flash('The project has no Data sections yet.'); return; }
        const want = JSON.stringify(entries);
        void this.act(() => p.setProjectDefaultFields(entries, true, body.spare()), false, undefined, undefined, 'Apply to Every Data Section').then(() => {
          // (said only when it was saved: a change that failed has said why already)
          if (this.project === p && p.dataSections.every((s) => JSON.stringify(defaultFieldsOf(s)) === want)) this.host.flash(`Every Data section (${p.dataSections.length}) has this list of fields now.`);
        });
      },
    });
    card.append(body.el);
    out.append(card);
  }

  /** A Data section's dashboard, at the top of its page. */
  private dashboardCard(out: HTMLElement, s: SiSection): void {
    const slot = el('div', 'si-dash-slot');
    const draw = (): void => {
      slot.replaceChildren(sectionDashboard(this.gridOptions(sectionScope(s), false), this.waitingForFacts));
      // (at once when the page is scrolled down: the headers drawn again don't show at the top for a frame)
      if (slot.isConnected) pinDashHeads(this.page); else this.pinHeadsSoon();
    };
    draw();
    this.dashRedraw = draw;
    out.append(slot);
  }

  /** The project's Dashboard page: its progress, then every compound. */
  private dashboardPage(out: HTMLElement): void {
    const p = this.project!;
    const tab = this.pageTabs(out, 'project', [['dashboard', 'Dashboard'], ['ids', 'ID Tables'], ['fields', 'Default Fields']]);
    if (tab === 'ids') { this.idTablePanel(out, p.dataSections); return; }
    if (tab === 'fields') { this.projectFieldsPanel(out); return; }
    const slot = el('div', 'si-dash-slot');
    const draw = (): void => {
      const o = this.gridOptions(projectScope(p), true);
      const bySection: [SiSection, Row[]][] = p.dataSections.map((s) => [s, o.rows.filter((r) => r.compound.sectionId === s.id)]);
      const grid = el('div', 'si-card si-dash-card');
      const head = el('div', 'si-card-head');
      head.append(el('h3', 'si-sub', 'Every compound'), el('span', 'muted si-dash-sum', summaryText(o.rows)));
      grid.append(head, dashboardGrid(o));
      if (this.waitingForFacts) grid.append(el('p', 'muted si-note', 'Still reading some structures…'));
      slot.replaceChildren(projectSummaryCard({
        summary: summarize(p, bySection, this.activeProjectWarnings),
        openSection: (s) => this.go({ kind: 'section', id: s.id }),
        openWarnings: () => this.go({ kind: 'warnings' }),
      }), grid);
      if (slot.isConnected) pinDashHeads(this.page); else this.pinHeadsSoon();
    };
    draw();
    this.dashRedraw = draw;
    out.append(slot);
  }

  /** The Dashboard tab shows on the Dashboard and on a Data section's page, with the view's choices. */
  private dashShown(): void {
    const tab = this.ribbon.querySelector<HTMLElement>('[data-si-tab="dash"]')!;
    const t = this.dashTarget();
    tab.hidden = !t;
    if (!t) { if (tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home'); return; }
    this.ribbon.querySelector<HTMLSelectElement>('select[data-si-dash="filter"]')!.value = filterOf(t.scope);
    for (const b of this.ribbon.querySelectorAll('[data-si-dash="split"]')) b.setAttribute('aria-pressed', String(isSplit(t.scope)));
    for (const b of this.ribbon.querySelectorAll('[data-si-dash="compact"]')) b.setAttribute('aria-pressed', String(isCompact(t.scope)));
  }

  private async dashCommand(cmd: string, value = ''): Promise<void> {
    const p = this.project;
    const t = this.dashTarget();
    if (!p || !t) return;
    if (cmd === 'refresh') { this.forgetStructure(); this.warnings.clear(); this.shownKey = ''; this.refresh(); return; }
    if (p.readOnly) { this.host.flash('This SI project is open read-only: the dashboard’s choices can’t be saved.'); this.dashShown(); return; }
    const change = async (f: () => void): Promise<void> => {
      await this.act(() => this.savedOr(t.holder, f, t.save), false);
      this.dashRedraw?.();
      this.dashShown();
    };
    if (cmd === 'filter') await change(() => setView(t.holder, 'filter', value, t.viewKey));
    else if (cmd === 'split') await change(() => setView(t.holder, 'split_nuclei', !isSplit(t.scope), t.viewKey));
    else if (cmd === 'compact') await change(() => setView(t.holder, 'compact', !isCompact(t.scope), t.viewKey));
    else if (cmd === 'columns') {
      const all = availableColumns(t.scope);
      const chosen = chosenColumns(t.scope);
      const hidden = hiddenFixed(t.scope);
      const fixed = (Object.keys(FIXED_COLUMNS) as FixedColumn[]).filter((k) => k !== 'section' || t.viewKey === 'project_dashboard');
      const box = (k: FixedColumn) => ({ name: `fixed:${k}`, label: FIXED_COLUMNS[k], value: String(!hidden.has(k)), type: 'checkbox' as const });
      const got = await ask('Columns', [
        ...fixed.filter((k) => k !== 'done').map(box),
        ...all.map((k) => ({ name: k, label: fieldLabel(t.scope, k), value: String(chosen.includes(k)), type: 'checkbox' as const })),
        box('done'),
      ], {
        ok: 'Show Columns', note: 'The columns shown besides the ID and name. On the dashboard, drag a header to move its column and its right border to change its width; right-click a header for this list.',
      });
      if (!got) return;
      // (the order chosen is kept: fields shown again go back where the full list has them)
      const keep = all.filter((k) => got[k] === 'true');
      const ordered = keep.reduce((list, k) => withColumn(list, k, all), chosen.filter((k) => keep.includes(k)));
      const hide = fixed.filter((k) => got[`fixed:${k}`] !== 'true');
      await change(() => {
        const v = t.holder[t.viewKey];
        if (keep.length === all.length && ordered.every((k, i) => k === all[i])) { if (v && typeof v === 'object') delete (v as Json).columns; } else setView(t.holder, 'columns', ordered, t.viewKey);
        if (hide.length) setView(t.holder, 'hidden_columns', hide, t.viewKey); else { const w = t.holder[t.viewKey]; if (w && typeof w === 'object') delete (w as Json).hidden_columns; }
      });
    } else if (cmd === 'colors') {
      const body = statusColorsBody(statusColors(p.settings));
      const got = await ask('Status Colors', [], { ok: 'Use Colors', note: 'The color of each kind of dashboard cell, for this project. Cells are tinted lightly so their text stays readable.', body: body.el });
      if (!got) return;
      const colors = body.read();
      await this.act(() => this.savedOr(p.settings, () => storeStatusColors(p.settings, colors), () => p.saveSettings()), false);
      this.dashRedraw?.();
    }
  }

  /** Open a compound's page at one of its fields ('' for the top). */
  private openAt(c: SiCompound, key: string): void {
    this.go({ kind: 'compound', id: c.id });
    if (!key) return;
    requestAnimationFrame(() => {
      // (the structure is in the page's header, not in a field of its own)
      const row = this.page.querySelector<HTMLElement>(key === 'structure' ? '.si-cpd-head .si-struct' : `.si-field[data-key="${CSS.escape(key)}"]`);
      if (!row) return;
      scrollToItem(row, 'center');
      (row.matches('button') ? row : row.querySelector<HTMLElement>('input, select, textarea, [contenteditable="true"], button'))?.focus({ preventScroll: true });
      row.classList.remove('si-flash');
      void row.offsetWidth;
      row.classList.add('si-flash');
      setTimeout(() => row.classList.remove('si-flash'), HIGHLIGHT_MS);
    });
  }

  /** Where a project warning is: how the Warnings page names the place, and what opens it. */
  private placeOf(w: ProjectWarning): { id: string; name: string; open: (() => void) | null } {
    const p = this.project!;
    const [kind, id] = w.place;
    if (kind === 'front') return { id: '', name: id === 'cover' ? 'Cover page' : textBlockName(this.project?.settings ?? {}), open: () => this.go({ kind: 'project' }) };
    if (kind === 'references') return { id: '', name: 'References', open: () => this.go({ kind: 'references' }) };
    if (kind === 'section') {
      const s = p.findSection(id);
      if (s) return { id: '', name: s.name, open: () => this.go({ kind: 'section', id }) };
    }
    if (kind === 'scheme') {
      const k = p.schemes.find((x) => x.id === id);
      if (k) return { id: '', name: `Scheme page “${String(k.data.name || 'Scheme')}”`, open: () => this.go({ kind: 'scheme', id }) };
    }
    if (kind === 'compound') {
      const c = p.compounds.find((x) => x.id === id);
      if (c) return { id: this.idOf(c), name: compoundName(c) || 'unnamed compound', open: () => this.openAt(c, w.field) };
    }
    return { id: '', name: 'The project', open: null };
  }

  /** The Warnings page shows what is ignored and turned off, to bring it back. */
  private warnHidden = false;

  private warningsPage(out: HTMLElement): void {
    const p = this.project!, host = this.warningsHost, hidden = this.warnHidden;
    const again = (): void => { this.shownKey = ''; this.refresh(); };
    const card = el('div', 'si-card si-warn-list');
    const head = el('div', 'si-card-head');
    const h = el('h2', 'si-title', hidden ? 'Ignored and Turned Off' : 'Warnings');
    addInfo(h, 'The automatic checks of every compound (HRMS, NMR, yields, spectra, IDs, general procedures) and of the project. Warnings never block anything. Ignore one that doesn’t apply: it comes back if the data it is about changes. Its ⋯ menu turns that type of warning off for this project, or everywhere.');
    head.append(h);
    const button = (label: string, cls: string, title: string, run: () => void): HTMLButtonElement => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.title = title;
      b.dataset.siView = '';
      b.addEventListener('click', run);
      return b;
    };
    const ms = this.msState(p).result;
    const msList = ms ? ms.findings.filter((f) => f.status === (hidden ? 'dismissed' : 'problem')) : [];
    const off = offTypes(host), ignored = host.ignored().length + (ms?.findings.filter((f) => f.status === 'dismissed').length ?? 0);
    const acts = el('div', 'si-warn-acts');
    if (hidden) {
      acts.append(button('Warnings Settings', 'si-link', 'Choose which types of warnings are listed, and which a review includes', () => host.settings()));
      if (!p.readOnly && (off.here.length || host.ignored().length)) acts.append(button('Restore All in This Project', '', 'Show every ignored warning again, and turn on every type that is off for this project. Dismissed results of the Manuscript Check are restored one by one', () => host.restoreAll()));
      acts.append(button('‹ Back', '', 'Back to the warnings', () => { this.warnHidden = false; again(); }));
    } else {
      const said = hiddenText(ignored, off.here.length + off.everywhere.length), review = host.items('review').length;
      if (said) acts.append(button(said, 'si-link', 'See them, and bring them back', () => { this.warnHidden = true; again(); }));
      if (review) acts.append(button(review === host.items('list').length ? 'Review' : `Review (${review})`, 'primary', `Go through the ${review} warning${review === 1 ? '' : 's'} a review includes, one at a time`, () => host.review()));
    }
    head.append(acts);
    card.append(head);
    let any = false;
    // the project's own warnings first, each under where it is
    const own = hidden ? this.projectWarningsNow.filter((w) => siIgnored(p, { c: null, w })) : this.activeProjectWarnings;
    if (own.length) {
      any = true;
      card.append(el('h3', 'si-sub', 'Project'));
      const groups = new Map<string, ProjectWarning[]>();
      for (const w of own) groups.set(w.place.join(':'), [...(groups.get(w.place.join(':')) ?? []), w]);
      for (const list of groups.values()) {
        const at = this.placeOf(list[0]);
        const who = el(at.open ? 'button' : 'div', 'si-warn-cpd');
        if (who instanceof HTMLButtonElement) { who.type = 'button'; who.title = 'Open this page'; }
        if (at.id) who.append(el('b', 'si-cid', at.id), document.createTextNode(' ' + at.name)); else who.textContent = at.name;
        if (at.open) who.addEventListener('click', at.open);
        card.append(who, ...list.map((w) => this.warningLine({ c: null, w })));
      }
    }
    for (const s of p.dataSections) {
      const rows: HTMLElement[] = [];
      for (const c of compoundsOf(s)) {
        const list = hidden ? this.dismissedWarnings(c) : this.activeWarnings(c);
        if (!list.length) continue;
        const who = el('button', 'si-warn-cpd');
        who.type = 'button';
        who.title = 'Open this compound';
        who.append(el('b', 'si-cid', this.idOf(c)), document.createTextNode(' ' + (compoundName(c) || 'unnamed compound')));
        who.addEventListener('click', () => this.go({ kind: 'compound', id: c.id }));
        rows.push(who, ...list.map((w) => this.warningLine({ c, w })));
      }
      if (!rows.length) continue;
      any = true;
      card.append(el('h3', 'si-sub', s.name), ...rows);
    }
    if (msList.length) {
      any = true;
      const head3 = el('h3', 'si-sub', 'Manuscript Check');
      const go = el('button', 'si-link', 'Open the Manuscript Check');
      go.type = 'button';
      go.addEventListener('click', () => this.go({ kind: 'manuscript' }));
      card.append(head3, ...msList.map((f) => this.msWarningLine(f)), go);
    }
    if (hidden) {
      for (const [title, list, here] of [['Off for This Project', off.here, true], ['Off Everywhere', off.everywhere, false]] as const) {
        if (!list.length) continue;
        any = true;
        card.append(el('h3', 'si-sub', title), ...list.map((id) => {
          const line = el('div', 'si-warn');
          line.append(el('span', 'si-warn-text', typeName(id)));
          if (!here || !p.readOnly) line.append(button('Turn On', 'si-link si-warn-do', here ? 'Show this type of warning in this project again' : 'Show this type of warning in every file again', () => (here ? host.setOffHere(id, false) : host.setOffEverywhere(id, false))));
          return line;
        }));
      }
      if (!any) card.append(el('p', 'muted si-note', 'Nothing is ignored or turned off.'));
    } else if (this.kept(p).loading || p.compounds.some((c) => !this.warnings.has(c.id))) card.append(el('p', 'muted si-note', 'Still reading some structures…'));
    else if (!any) card.append(el('p', 'muted si-note', 'No warnings to look at.'));
    out.append(card);
    if (!hidden) void this.customTextWarnings(p, card);
  }

  /** The text typed in the Live Preview where no field is: listed on the Warnings page (no field holds it), each opening its page. */
  private async customTextWarnings(p: SiProject, card: HTMLElement): Promise<void> {
    const drawn = this.drawn;
    const items = await readCustomText(p.folder);
    if (!items.length || drawn !== this.drawn || this.project !== p) return;
    const h = el('h3', 'si-sub', 'Custom Text');
    addInfo(h, 'Text typed in the Live Preview where no field is. It prints where it was typed, after the field before it; no field holds it, so it is marked in the preview. Text whose page is gone prints at the end of the SI.');
    const rows = items.map((x) => {
      const [kind, id] = x.node.split(':');
      const c = kind === 'compound' ? p.compounds.find((y) => y.id === id) : undefined;
      const sec = kind === 'section' ? p.findSection(id) : undefined;
      const k = kind === 'scheme' ? p.schemes.find((y) => y.id === id) : undefined;
      const gone = (kind === 'compound' && !c) || (kind === 'section' && !sec) || (kind === 'scheme' && !k);
      const where = c ? `${this.idOf(c)} ${compoundName(c) || 'unnamed compound'}` : sec ? sec.name : k ? String(k.data.name || 'Scheme') : kind === 'project' ? 'Front pages' : 'A page that is gone';
      const line = el('button', 'si-warn si-warn-project');
      line.type = 'button';
      line.title = gone ? 'Its page is gone: it prints at the end of the SI. Open the SI’s first page' : 'Open its page';
      line.innerHTML = svg('warn', 13);
      const text = customShown(x).replace(/\s+/g, ' ').trim();
      line.append(el('span', 'si-warn-text', `${where}${gone ? ' (now at the end of the SI)' : ''}: “${text.length > 80 ? text.slice(0, 79) + '…' : text}”`));
      line.addEventListener('click', () => this.go(c ? { kind: 'compound', id: c.id } : sec ? { kind: 'section', id: sec.id } : k ? { kind: 'scheme', id: k.id } : { kind: 'project' }));
      return line;
    });
    for (const n of card.querySelectorAll('.si-note')) if (n.textContent?.startsWith('No warnings')) n.remove();
    card.append(h, ...rows);
  }

  /** A manuscript check result on the Warnings page: click it to open the compound at the field concerned. */
  private msWarningLine(f: MsFinding): HTMLElement {
    const line = el('div', `si-warn${f.status === 'dismissed' ? ' dismissed' : ''}`);
    line.innerHTML = svg('warn', 13);
    line.append(el('span', 'si-warn-text', f.message));
    const c = this.project!.compounds.find((x) => x.id === f.compound_id);
    if (c) {
      const b = el('button', 'si-link', 'Open');
      b.type = 'button';
      b.title = 'Open the compound at the field concerned';
      b.addEventListener('click', () => this.openAt(c, ({ structure: 'structure', yield: 'yield', ee: 'ee', dr: 'dr', name: 'name', conditions: 'procedure', deviation: 'procedure' } as Record<string, string>)[f.kind] ?? ''));
      line.append(b);
    }
    return line;
  }

  private partsEditor(body: HTMLElement, c: SiCompound, def: FieldDef): void {
    const p = this.project!;
    const v = valuesOf(c)[def.key];
    const value = v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
    const wrap = el('div', 'si-parts');
    for (const part of def.parts ?? []) {
      const cell = el('label', 'si-part');
      cell.dataset.part = part.key;
      if (part.label && (def.parts?.length ?? 0) > 1) {
        const plab = el('span', 'si-plabel');
        plab.append(...(part.htmlLabel ? richLabelNodes(part.htmlLabel) : [document.createTextNode(part.label)]));
        if (part.info) addInfo(plab, part.info);
        cell.append(plab);
      }
      const now = partText(value[part.key]);
      let input: HTMLInputElement | HTMLSelectElement;
      if (part.kind === 'choice') {
        const sel = el('select');
        sel.add(new Option('', ''));
        for (const ch of part.choices ?? []) sel.add(new Option(part.choiceLabels?.[ch] ?? ch, ch));
        if (now && !(part.choices ?? []).includes(now)) sel.add(new Option(now, now));
        sel.value = now;
        input = sel;
      } else {
        const inp = el('input');
        inp.value = now;
        if (part.placeholder) inp.placeholder = part.placeholder;
        if (part.kind === 'number') { inp.inputMode = 'decimal'; inp.classList.add('si-num'); }
        if (part.kind === 'combo') {
          const listId = `si-dl-${def.key}-${part.key}`;
          let dl = document.getElementById(listId) as HTMLDataListElement | null;
          if (!dl) { dl = el('datalist'); dl.id = listId; document.body.append(dl); }
          const used = this.usedValues(def, part);
          dl.replaceChildren(...learnedChoices(part, used).map((x) => new Option(x, x)));
          inp.setAttribute('list', listId);
        }
        input = inp;
      }
      input.setAttribute('aria-label', `${def.label}${part.label ? ' ' + part.label : ''}`);
      const save = (): void => {
        // (what the box holds now: a save before this one may show it as saved then, before this one's turn)
        const typed = input.value;
        void this.act(async () => {
          const formula = (): string => partText((valuesOf(c).hrms as Json | undefined)?.formula), before = def.key === 'hrms' ? formula() : '';
          await p.setPart(c, def.key, part.key, typed);
          // (an adduct can bring or take back M's formula: its box shows it, unless something else is being typed there)
          const m = def.key === 'hrms' && formula() !== before ? body.querySelector<HTMLInputElement>('input[aria-label="M formula"]') : null;
          if (m && m.value === before) this.showSaved(m, formula());
          if (def.key === 'hrms') await this.saveFound(c, p);
          beside();
        }, false, c);
      };
      if (input instanceof HTMLInputElement) this.bind(input, save); else input.addEventListener('change', save);
      cell.append(input);
      if (part.suffix) cell.append(el('span', 'si-suffix', part.suffix));
      wrap.append(cell);
      // (beside the box while it is empty: typing there puts it away, emptying it brings it back)
      let chip: HTMLElement | null = null;
      const beside = (): void => {
        chip?.remove();
        chip = input.value.trim() ? null : suggestionChip(this.suggestionHost, c, def.key, part.key, (at) => this.reviewSuggestions(at));
        if (chip) cell.after(chip);
      };
      beside();
      input.addEventListener('input', () => { if (chip) chip.hidden = !!input.value.trim(); });
    }
    body.append(wrap);
    // (an HRMS adduct left empty is read by the ionization, EI as [M]+•, negative ESI as [M−H]−: the empty box shows which, as typed now)
    if (def.key === 'hrms') {
      const ion = wrap.querySelector<HTMLInputElement>('[data-part="ionization"] input');
      const adduct = wrap.querySelector<HTMLInputElement>('[data-part="adduct"] input');
      if (ion && adduct) {
        // (with raised charges, as the "Printed as" box shows them; a choice picked from the list too)
        const auto = (): void => { adduct.placeholder = isUndecided(valuesOf(c).hrms, 'adduct') ? '' : `auto: ${adductDisplay(hrmsAdduct({ ionization: ion.value, adduct: '' }))}`; };
        auto();
        ion.addEventListener('input', auto);
        ion.addEventListener('change', auto);
      }
    }
    // a name filled in from PubChem says so, while it is unchanged
    const nv = valuesOf(c)[def.key];
    const from = def.key === 'name' && nv && typeof nv === 'object' && !Array.isArray(nv) ? (nv as Json).from_pubchem : null;
    if (from && typeof from === 'object' && !Array.isArray(from) && (from as Json).name === (nv as Json).text) {
      const f = from as Json;
      const note = el('div', 'muted si-note si-pubchem-note', 'Name from PubChem');
      const cid = Number(f.cid);
      if (cid > 0) {
        const a = el('a', '', `CID ${cid}`);
        a.href = PUBCHEM_PAGE + cid;
        a.addEventListener('click', (e) => { e.preventDefault(); void import('./links-ui').then(({ followLink }) => followLink(a.href)); });
        note.append(' ', a);
      }
      note.append(f.stereo === false ? ': found without stereochemistry, so check the stereodescriptors. It can be edited.' : '. It can be edited.');
      body.append(note);
    }
  }

  private usedValues(def: FieldDef, part: Part): string[] {
    const p = this.project!;
    if (!part.learn) return [];
    const out = p.usedPartValues(def.key, part.key);
    for (const also of part.learnAlso ?? []) { const [f, k] = also.split('.'); out.push(...p.usedPartValues(f, k)); }
    return out;
  }

  private textBox(body: HTMLElement, c: SiCompound, key: string, placeholder = ''): void {
    const p = this.project!;
    const box = new SiRichBox(p.compoundText(c, key), { label: this.label, mentionable: this.mentionable, refused: (m) => this.host.flash(m), changed: (t, knew) => void this.act(() => p.writeCompoundText(c, key, t, knew), false, c, () => box) }, true, placeholder);
    this.boxes.push(box);
    body.append(box.el);
  }

  private procedureEditor(body: HTMLElement, c: SiCompound): void {
    const p = this.project!;
    const gps = p.dataSections.flatMap((x) => p.generalProcedures(x));
    const v = valuesOf(c).procedure;
    const choice = v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {};
    const gpId = partText(choice.gp);
    if (gps.length) {
      const r = el('label', 'si-part');
      r.append(el('span', 'si-plabel', 'General procedure'));
      const sel = el('select');
      sel.add(new Option('None (type the procedure)', ''));
      for (const gp of gps) sel.add(new Option(partText(gp.name) || 'General procedure', partText(gp.id)));
      sel.value = gpId;
      // (from the compound as it is when saved, as the boxes below do: what was typed in them since the page was drawn is kept)
      sel.addEventListener('change', () => void this.act(() => {
        const now = valuesOf(c).procedure;
        const cur = now && typeof now === 'object' && !Array.isArray(now) ? (now as Json) : {};
        return p.setValue(c, 'procedure', { ...cur, gp: sel.value, values: (cur.values as Json) ?? {} });
      }));
      r.append(sel);
      body.append(r);
    }
    const gp = p.compoundGp(c);
    if (!gp) { this.textBox(body, c, 'procedure', 'Type the experimental procedure'); return; }
    // one box per word in {braces} of the general procedure's sentence; the automatic ones show what they become
    const vals = (choice.values && typeof choice.values === 'object' ? choice.values : {}) as Json;
    const AUTO: Record<string, string> = { gp: partText(gp.name), product: this.idOf(c), scale: this.autoScale(c), yield: this.autoYield(c), purification: this.autoPurification(c) };
    const wrap = el('div', 'si-parts');
    const seen = new Set<string>();
    for (const m of partText(gp.sentence).matchAll(/\{([^{}]+)\}/g)) {
      const name = m[1].trim();
      const k = name.toLowerCase().split(/\s+/).join(' ');
      if (seen.has(k) || k === 'gp') continue;
      seen.add(k);
      const stored = Object.keys(vals).find((x) => x.toLowerCase().split(/\s+/).join(' ') === k) ?? name;
      const cell = el('label', 'si-part si-gp-part');
      cell.append(el('span', 'si-plabel', name));
      const box: SiRichBox = new SiRichBox(partText(vals[stored]), {
        label: this.label, mentionable: this.mentionable, refused: (m) => this.host.flash(m),
        // (from the compound as it is when saved: the other boxes' values typed since the page was drawn are kept)
        changed: (t) => void this.act(() => {
          const now = valuesOf(c).procedure;
          const cur = now && typeof now === 'object' && !Array.isArray(now) ? (now as Json) : {};
          const curVals = (cur.values && typeof cur.values === 'object' && !Array.isArray(cur.values) ? cur.values : {}) as Json;
          return p.setValue(c, 'procedure', { ...cur, values: { ...curVals, [stored]: t } });
        }, false, c, () => box),
      }, false, AUTO[k] ? `auto: ${AUTO[k]}` : '');
      this.boxes.push(box);
      cell.append(box.el);
      wrap.append(cell);
    }
    body.append(wrap);
  }

  private autoScale(c: SiCompound): string {
    // (none from a field off the page: the printed sentence doesn't use it either)
    const v = (fieldKeys(c).includes('scale') ? valuesOf(c).scale : undefined) as Json | undefined;
    const n = v ? partText(v.value).trim() : '';
    return n ? `${n} ${partText(v!.unit).trim() || 'mmol'}` : '';
  }
  private autoYield(c: SiCompound): string {
    // (none from a field off the page: the printed sentence doesn't use it either)
    const v = (fieldKeys(c).includes('yield') ? valuesOf(c).yield : undefined) as Json | undefined;
    const n = v ? partText(v.percent).trim() : '';
    return percentText(n);
  }
  private autoPurification(c: SiCompound): string {
    // (none from a field off the page: the printed sentence doesn't use it either)
    const v = (fieldKeys(c).includes('purification') ? valuesOf(c).purification : undefined) as Json | undefined;
    if (!v || !partText(v.method).trim()) return '';
    const inside = [partText(v.phase).trim(), partText(v.eluent).trim()].filter(Boolean).join(', ');
    return partText(v.method).trim() + (inside ? ` (${inside})` : '');
  }

  private nmrEditor(body: HTMLElement, c: SiCompound): void {
    const p = this.project!;
    const reports = (): Json[] => (Array.isArray(valuesOf(c).nmr) ? valuesOf(c).nmr : []) as Json[];
    /**
     * Change one report as the compound has them when its turn comes (another program, or the Live
     * Preview, may have changed the others since the page was drawn), and save it. `was`: what the
     * line shows, to find its report by when others were put in or taken out before it.
     */
    const change = (line: number, was: { now: string }, f: (list: Json[], i: number) => void): Promise<void> => {
      const list = cloneJson(reports()) as Json[];
      const at = placeOf(line);
      // (one that had no id can have got one since, from another program or as it was read again, with a label from the live
      // link and its parts in another order: it is known by the rest of it)
      const then = JSON.parse(was.now) as Json;
      const isIt = (x: Json): boolean => JSON.stringify(x) === was.now;
      const bare = (x: Json, isNamed = !!partText(then.label)): string => JSON.stringify(Object.keys(x).filter((k) => k !== 'id' && (k !== 'label' || isNamed)).sort().map((k) => [k, x[k]]));
      // (not one that another line shows, and of several only the one in its place)
      const others = new Set(lines.flatMap((x) => (x === was ? [] : [partText((JSON.parse(x.now) as Json).id)])));
      // (nor the one of a line that has its label)
      const labeled = new Set(partText(then.label) ? [] : lines.flatMap((x) => { const o = JSON.parse(x.now) as Json; return x === was || !partText(o.label) ? [] : [bare(o, true)]; }));
      const named = partText(then.id) ? [] : list.flatMap((x, k) => (partText(x.id) && !others.has(partText(x.id)) && !labeled.has(bare(x, true)) && bare(x) === bare(then) ? [k] : []));
      // (another line with the same text and nothing to tell it by, a label or an ID: a report labeled since is this one's only in its place)
      const hasTwin = !partText(then.label) && lines.some((x) => { const o = JSON.parse(x.now) as Json; return x !== was && !x.isGone && !partText(o.id) && !partText(o.label) && bare(o) === bare(then); });
      // (nor in its place once reports were taken out or put in: that can be the other one's)
      const isMoved = list.length !== lines.filter((x) => !x.isGone).length, isOthers = (k: number): boolean => hasTwin && !!partText(list[k].label);
      const only = named.includes(at) && !(isMoved && isOthers(at)) ? at : named.length === 1 && !isOthers(named[0]) ? named[0] : -1;
      // (one that got an ID in its place is this line's, whatever other report says the same)
      // (each line's report by the order they are in, those that read the same first, then those that only got an ID or a label:
      // so of two that read the same each line has its own, whatever was put in or taken out before them)
      const live = lines.filter((x) => !x.isGone), texts = list.map((x) => JSON.stringify(x)), its = live.map((x) => { const o = JSON.parse(x.now) as Json; return { x, o, bare: bare(o, true) }; });
      const bares = list.map((x) => bare(x, true)), plain = list.map((x) => bare(x, false)), pairs = pairInOrder(its, list.map((_, k) => k), ({ x, o, bare: b }, k) => (x.now === texts[k] || (!!partText(o.id) && partText(o.id) === partText(list[k].id)) ? live.length + 1 : !partText(o.id) && b === (partText(o.label) ? bares : plain)[k] ? 1 : 0));
      const own = pairs[live.findIndex((x) => x === was)] ?? -1, taken = new Set(pairs.filter((k) => k !== own));
      const same = own >= 0 && isIt(list[own]) ? own : only === at && !isMoved ? at : list.findIndex((x, k) => isIt(x) && !taken.has(k)), i = same >= 0 ? same : only;
      f(list, i);
      return p.setValue(c, 'nmr', list);
    };
    // (what each line of the page shows, to tell a report another line shows from one changed elsewhere)
    const lines: { now: string; isGone: boolean }[] = [];
    /** The place of a line's report, without those of lines removed before it. */
    const placeOf = (line: number): number => line - lines.slice(0, line).filter((x) => x.isGone).length;
    reports().forEach((r, at) => {
      const id = partText(r.id), shown = { now: JSON.stringify(r), next: '', isGone: false };
      lines.push(shown);
      const nucleus = (json: string): string => partText((JSON.parse(json) as Json).nucleus);
      // (typed in a line and the line then removed: its box, saved as the page goes, has no report to change)
      const edit = (part: Json): Promise<void> => (shown.isGone ? Promise.resolve() : change(at, shown, (list, i) => {
        // (its own text changed too: it is known by its id; without ids the report of its nucleus in its place is the one typed over;
        // none there, one another line shows, or as many as were taken out or put in that its place is not known, it is a new one)
        const byId = id ? list.findIndex((x) => partText(x.id) === id) : -1;
        const own = list[placeOf(at)];
        const there = list.length === lines.filter((x) => !x.isGone).length && !id && !partText(own?.id) && partText(own?.nucleus) === nucleus(shown.now) && !lines.some((x) => x !== shown && !x.isGone && x.now === JSON.stringify(own));
        const to = i >= 0 ? list[i] : byId >= 0 ? list[byId] : there ? own : null;
        const { id: _id, label, ...rest } = JSON.parse(shown.now) as Json;
        // (its label too, unless a report of the nucleus it has now has it: a label names one)
        const nuc = partText(part.nucleus) || nucleus(shown.now);
        const next = Object.assign(to ?? { ...rest, ...(partText(label) && !list.some((x) => partText(x.label).trim() === partText(label).trim() && reportNucleus(partText(x.nucleus)) === reportNucleus(nuc)) ? { label } : {}) }, part);
        if (!to) list.push(next);
        shown.next = JSON.stringify(next);
      }).then(() => { shown.now = shown.next; }));
      const line = el('div', 'si-nmr');
      const sel = el('select');
      for (const n of NUCLEI) sel.add(new Option(nucleusLabel(n), n));
      const nuc = partText(r.nucleus);
      if (nuc && !(NUCLEI as readonly string[]).includes(nuc)) sel.add(new Option(nuc, nuc));
      sel.value = nuc;
      sel.setAttribute('aria-label', 'Nucleus');
      sel.addEventListener('change', () => void this.act(() => edit({ nucleus: sel.value }), false, c));
      const box = new SiRichBox(partText(r.text), { label: this.label, refused: (m) => this.host.flash(m), changed: (t) => void this.act(() => edit({ text: t }), false, c, () => box) }, false, `${nucleusLabel(nuc || '1H')} NMR (400 MHz, CDCl₃) δ …`);
      this.boxes.push(box);
      const rm = el('button', 'si-mini', '✕');
      rm.type = 'button';
      rm.title = 'Remove this report';
      // (a second click before the page is drawn again finds the report gone: it removes nothing, not the last one)
      rm.addEventListener('click', () => void this.act(() => { if (shown.isGone) return Promise.resolve(); return change(at, shown, (list, i) => { if (i < 0) throw new SiProjectError('This report has changed since the page was drawn, so it was not removed. Try again.'); list.splice(i, 1); }).then(() => { shown.isGone = true; }); }));
      line.append(sel, box.el, rm);
      body.append(line);
    });
  }

  private citationsEditor(body: HTMLElement, c: SiCompound): void {
    const p = this.project!;
    const v = valuesOf(c).references;
    const value = (v && typeof v === 'object' && !Array.isArray(v) ? v : { text: '', refs: [] }) as Json;
    const refs = Array.isArray(value.refs) ? (value.refs as string[]) : [];
    const live = (): Json => { const now = valuesOf(c).references; return (now && typeof now === 'object' && !Array.isArray(now) ? now : value) as Json; };
    const box = new SiRichBox(partText(value.text), { label: this.label, refused: (m) => this.host.flash(m), changed: (t) => void this.act(() => p.setValue(c, 'references', { ...live(), text: t }), false, c, () => box) }, false);
    this.boxes.push(box);
    body.append(box.el);
    const chips = el('div', 'si-chips');
    for (const id of refs) {
      const r = p.reference(id);
      const n = p.references.findIndex((x) => x.id === id) + 1;
      const chip = el('span', 'si-chip', r ? `[${n}] ${shortRef(r)}` : `${id} (not in the project’s references)`);
      const x = el('button', 'si-x', '✕');
      x.type = 'button';
      x.title = 'Take this citation out';
      x.addEventListener('click', () => void this.act(() => { const now = live(); return p.setValue(c, 'references', { ...now, refs: (Array.isArray(now.refs) ? (now.refs as string[]) : []).filter((y) => y !== id) }); }));
      chip.append(x);
      chips.append(chip);
    }
    body.append(chips);
  }

  // ---------------------------------------------------------------- commands

  /** The Live Preview's saves, each with why it is to be tried again. */
  private triedAgain = new WeakMap<() => Promise<unknown>, NotSavedYet | null>();

  /** A box's save starting now (bind): the box and the text it saves, for act() to know. */
  private boxSaving: { input: HTMLInputElement; value: string } | null = null;
  /** While the page is drawn again after a box's save that failed: that box and the text it could not save. */
  private redrawFailed: { input: HTMLInputElement; value: string } | null = null;

  /**
   * Run a change to the project, then show it; a problem is said, not thrown.
   * `f` must not wait for another `act` (or `commitAll`) itself: a project's changes run one
   * after another, each written before the next starts, so two saves of one file can't cross.
   * `only`: the change is to this compound's values alone (the other compounds aren't checked again).
   */
  private act(f: () => Promise<unknown>, redraw = true, only?: SiCompound, typed?: () => SiRichBox, label = 'Edit', foldOnto?: string): Promise<void> {
    const p = this.project;
    if (!p) return Promise.resolve();
    const from = this.boxSaving;
    this.boxSaving = null;
    // (what could not be written before goes first)
    this.tryHeld(p);
    return this.actOn(p, { f, rev: p.revision, redraw, only, typed, label, foldOnto, from });
  }
  /** `isHeld`: a change kept from before, tried again. */
  private actOn(p: SiProject, change: Held, isHeld = false): Promise<void> {
    const { f, rev, redraw, only, typed, label, foldOnto, from } = change;
    const k = this.kept(p);
    const run = k.queue.then(async () => {
      // (written, or given back, meanwhile)
      if (isHeld && !k.held.includes(change)) return;
      const refused = p.refusals, before = [...k.held], drop = (): void => { k.held = k.held.filter((h) => h !== change); };
      const j = journalOf(p.folder);
      let failed = false;
      try {
        if (p.revision !== rev) throw new SiProjectError(READ_AGAIN);
        const write = (): Promise<unknown> => (j ? (foldOnto ? j.foldStep(label, foldOnto, f) : j.step(label, f)) : f());
        await (isHeld ? p.writingKept(write) : write());
        this.sayLeftUndone(p);
        if (from) this.drawnAs.set(from.input, from.value);
        if (isHeld) {
          this.passHeld(p, before.slice(0, before.indexOf(change)));
          drop();
          k.stale = true;
          // (once what is typed now is written too)
          this.showOutside(p);
          return;
        }
        this.passHeld(p, before);
      } catch (e) {
        failed = true;
        p.leftUndone.length = 0;   // (of a step that failed: nothing to say with a later one)
        // (the Live Preview's, which it tries again by itself and says: the page is not drawn again, as that would take away what was
        // typed in a box of it that can't be saved now either)
        if (this.triedAgain.has(f)) {
          const later = stillToSave(e);
          if (later instanceof NotSavedYet) { this.triedAgain.set(f, later); k.stale = true; k.failed++; k.heldCount++; return; }
        }
        if (isHeld) {
          k.heldCount += p.refusals - refused;
          // (the project was read again, or is read-only now, or another program changed the same thing: it isn't written any more. No
          // question whose version stays: what is typed or saved under that could be newer than this)
          // (another kept one, or one just typed, of the same thing is refused too)
          if (e instanceof ChangedOutsideError) p.asking(e);
          if (p.revision !== rev || p.readOnly || e instanceof ChangedOutsideError) { this.passHeld(p, [change], e instanceof ChangedOutsideError); k.stale = true; this.showOutside(p); }
          return;
        }
        const isGone = typed ? !typed().el.isConnected : !!from && !from.input.isConnected;
        // (typed in a box, and changed by another program too: the person says whose stays, the page showing what is saved)
        if (e instanceof ChangedOutsideError && this.project === p && p.revision === rev && !p.readOnly && (typed || from || isStructureFile(e.path))) {
          k.stale = true;
          // (the page shows the other structure now, and its formula and warnings go by it)
          if (isStructureFile(e.path)) this.forgetStructure(p.compounds.find((c) => e.path.startsWith(`${c.folder}/`)), p);
          const cancelled = isGone ? (): void => { p.takeTheirs(e); this.giveBack([change], true); } : undefined;
          if (isGone && this.asked) { p.asking(e); this.giveBack([change], true); return; }
          if (typed) this.whoseBox(p, e, typed(), cancelled);
          else {
            this.whose(p, e, () => void this.actOn(p, isGone ? change : { ...change, from: null }), () => {}, false, cancelled);
            this.redrawFailed = from;
            this.shownKey = '';
            try { this.refresh(); } finally { this.redrawFailed = null; }
          }
          return;
        }
        k.failed++;
        // (typed in a box that is gone: what was typed stays here, to be written later)
        if ((typed || from) && (this.project !== p || isGone) && p.revision === rev && !p.readOnly) {
          k.heldCount += 1 + p.refusals - refused;
          k.stale = true;
          this.host.notAll?.(p);
          // (never over another program's change)
          if (e instanceof ChangedOutsideError) { p.asking(e); this.giveBack([change], true); return; }
          k.held.push(change);
        }
        this.host.flash(e instanceof SiProjectError ? e.message : `Could not save the change: ${e instanceof Error ? e.message : String(e)}`, 8000);
        // (a text box's save: the page is not drawn again from the folder, which would take away what was typed;
        // the text stays in its box, to be saved again when the box is left, or copied when the project is read-only now)
        if (typed && p.revision === rev && this.project === p) {
          k.stale = true;
          if (p.readOnly) this.lockPage(); else typed().unsaved();
          return;
        }
      }
      // (the project of another tab by now: its page is drawn when its tab shows)
      // (anything but one compound's own values: labels and the project's warnings may have changed)
      if (!only || failed) k.stale = true;
      if (this.project !== p) return;
      if (redraw || failed) this.shownKey = '';
      this.redrawFailed = failed ? from : null;
      try { this.refresh(failed || redraw ? undefined : only); } catch (e) { console.error('SI page could not be drawn', e); } finally { this.redrawFailed = null; }
      if (p.tookOutside()) this.showOutside(p);
    });
    k.queue = run.then(() => {}, () => {});
    return k.queue;
  }

  /**
   * A change to a project's files made by a page of its own (a scheme page, an X-ray structure's),
   * or from outside the tab: in the project's queue with every other change, as one step of
   * Undo. Its failure is the caller's to say. `f` must not wait for the queue itself.
   */
  change<T>(p: SiProject, label: string, f: () => Promise<T>): Promise<T> {
    const rev = p.revision;
    this.tryHeld(p);
    return this.queued(p, async () => {
      if (p.revision !== rev) throw new SiProjectError(READ_AGAIN);
      const before = [...this.kept(p).held];
      const j = journalOf(p.folder);
      let got: T;
      // (what a step that failed left undone isn't said with a later one)
      try { got = await (j ? j.step(label, f) : f()); } catch (e) { p.leftUndone.length = 0; this.kept(p).failed++; throw e; }
      this.passHeld(p, before);
      this.sayLeftUndone(p);
      // (once the caller has shown its own change)
      if (p.tookOutside()) setTimeout(() => this.showOutside(p));
      return got;
    });
  }

  /** The boxes of the page → what each held when it was drawn, or was last saved from it. */
  private drawnAs = new WeakMap<Element, string>();

  /**
   * Another program changed values that came in with a save here: the page shows them, drawn again
   * once nothing is being typed in a text or a table (which would be taken away).
   */
  private showOutside(p: SiProject): void {
    if (this.project !== p) return;
    const at = document.activeElement;
    if (at instanceof HTMLElement && this.page.contains(at) && at.isContentEditable) {
      at.addEventListener('blur', () => setTimeout(() => this.showOutside(p)), { once: true });
      return;
    }
    this.kept(p).stale = true;
    void this.commitAll(false).then(() => { if (this.project === p) { this.shownKey = ''; this.refresh(); } });
  }

  /** Whether the person is being asked whose version stays (asked once at a time). */
  private asked: SiProject | null = null;
  /** Whether the person is being asked whose version of something in the project stays. */
  isAskingOf(p: SiProject): boolean { return this.asked === p; }
  /** Something typed here was changed by another program too, and not saved: whose version stays is the person's to say. Cancel: what was typed in a text stays in its box, unsaved (`isText`); a field shows what is saved. */
  private whose(p: SiProject, e: ChangedOutsideError, mine: () => void, theirs: () => void, isText = true, cancelled?: () => void, unkept?: () => void, given?: () => void): void {
    // (said, not answered: the next save of it is refused again, and asks)
    if (this.asked) {
      p.asking(e);
      this.host.flash(`Another program changed ${e.path} too, so your change was not saved. Answer the question that is open first. ${isText ? 'You are asked about this change at the next save.' : 'Then make this change again to be asked about it.'}`, 8000);
      return;
    }
    this.asked = p;
    p.asking(e);
    const cancel = cancelled ? 'Cancel leaves the other version, and shows your text for you to copy.' : isText ? 'Cancel saves nothing for now; you are asked again at the next save.' : 'Cancel leaves the other version.';
    void (e.unreadable
      ? askChoice<'cancel' | 'theirs' | 'mine'>('File Can’t Be Read', 'Another program changed the file this is saved in, and it can’t be read now. It may be partly synced: wait a moment, then try again.', [
        { value: 'mine', label: 'Replace the File', careful: true }, { value: 'cancel', label: 'Cancel', primary: true },
      ], 'cancel', `File: ${e.path}. Replace the File saves it as this project has it, with your change; what the other program changed in it is lost (Undo brings the file back). ${isText ? cancel : 'Cancel saves nothing.'}`)
      : askChoice<'cancel' | 'theirs' | 'mine'>('Changed by Another Program', 'What you changed here was also changed in the project’s folder by another program since it was read. Whose version do you want to keep?', [
        { value: 'cancel', label: 'Cancel' }, { value: 'theirs', label: 'Use the Other Version' }, { value: 'mine', label: 'Keep Mine', primary: true, careful: true },
      ], 'cancel', `File: ${e.path}. Keep Mine replaces the other version (Undo brings it back). Use the Other Version drops ${isText ? 'what you typed' : 'your change'}. ${cancel}`)).finally(() => { this.asked = null; this.keptOf?.get(p)?.typed.look(); }).then((pick) => {
      if (pick === 'theirs') given?.();
      // (Cancel in a field leaves the other version too)
      if (pick === 'theirs' || (pick === 'cancel' && !isText)) p.takeTheirs(e);
      // (another tab shows by now: nothing can be written from here)
      if (pick === 'cancel' || (pick === 'mine' && this.project !== p)) (cancelled ?? unkept)?.();
      if (this.project !== p || pick === 'cancel') return;
      if (pick === 'mine') { p.keepMine(e); mine(); } else theirs();
    });
  }
  /** `cancelled`: the box is gone from the page, so Cancel can't leave the text in it. */
  private whoseBox(p: SiProject, e: ChangedOutsideError, box: SiRichBox, cancelled?: () => void): void {
    box.unsaved();
    const field = box.el.dataset.siTyped;
    const isGone = (): boolean => this.project !== p || !box.el.isConnected;
    // (its text is in the record of what is typed: given back once nothing is asked)
    const back = (): void => { if (isGone()) p.takeTheirs(e); };
    if (!cancelled && isGone()) {
      if (this.asked) { p.asking(e); return; }
      cancelled = back;
    }
    this.whose(p, e, () => box.commit(), () => { box.giveUp(); this.kept(p).stale = true; this.shownKey = ''; this.refresh(); }, true, cancelled, back, () => { box.giveUp(); if (field) this.kept(p).typed.forget(field); });
  }

  /** What a change that was made left undone, until it is said: with the command's own message, or alone when it has none. */
  private leftToSay = '';
  private sayLeftUndone(p: SiProject): void {
    const left = p.leftUndone.splice(0);
    if (!left.length) return;
    this.leftToSay = [...new Set(left)].join(' ');
    setTimeout(() => { const say = this.leftToSay; this.leftToSay = ''; if (say) this.host.flash(say, 10000); });
  }

  /**
   * Live Link (src/live/link.ts): an SI project open in a tab, as an AI assistant reads it
   * (src/si/live-si.ts): as saved, after the changes already on their way (what the person is
   * half-way through typing is theirs, and isn't saved for the assistant). Its warnings are those
   * worked out for the tab showing.
   */
  async liveRead(tab: Tab, what: SiReadWhat): Promise<Json> {
    const p = tab.si;
    if (!p) throw new Error(`"${tab.name}" is not an SI Project.`);
    await this.kept(p).queue;
    const shown = this.tab === tab && this.project === p;
    const ids = p.idReport();
    return readSi({
      p, ids,
      warnings: shown ? (c) => (this.warnings.has(c.id) ? this.activeWarnings(c) : null) : null,
      projectWarnings: shown && !this.kept(p).stale ? this.activeProjectWarnings : null,
      formula: (c) => this.factsOf(c, p)?.info?.formula ?? null,
      // (the Manuscript Check's problems, as the Warnings page lists them: for the tab showing, once checked)
      manuscript: shown && this.msState(p).result ? this.msState(p).result!.findings.filter((f) => f.status === 'problem').map((f) => ({ compound: f.compound_id ?? '', message: f.message })) : null,
    }, what);
  }

  /** The keys “M is” offers in a compound's HRMS field (as the page's choices have them), or null while its structure isn't read. */
  private speciesKeys(c: SiCompound, p: SiProject): string[] | null {
    const facts = this.factsOf(c, p);
    if (!facts?.info) return null;
    try { return hrmsSpecies(facts, {})?.choices?.map((x) => x[0]) ?? []; } catch { return null; }
  }

  /** Why an AI assistant's change has to wait: the person is typing in the SI page or its live preview (null: it needn't). */
  typingWhy(): string | null {
    const a = document.activeElement;
    if (!(a instanceof HTMLElement) || !this.pane.contains(a)) return null;
    const typing = a.isContentEditable || a.closest('[contenteditable="true"]') !== null || a instanceof HTMLTextAreaElement
      || (a instanceof HTMLInputElement && ['', 'text', 'search', 'number', 'email', 'url', 'tel'].includes(a.type));
    return typing ? 'The user is typing in the SI project in Chemweave. Try again in a moment.' : null;
  }

  /**
   * Live Link: a change an AI assistant (`who`) asks for in the SI project showing, refused while
   * the person types there, checked first and made as one step of Undo in the project's queue.
   * What was done (`changed`: whether anything was), or an Error saying why nothing was (or, when
   * it failed part way and couldn't be taken back, that part of it was saved).
   */
  async liveChange(tab: Tab, op: SiChange, args: Json, who: string, windowBusy?: () => string | null): Promise<{ done: string; changed: boolean }> {
    const p = tab.si;
    if (!p) throw new Error(`"${tab.name}" is not an SI Project.`);
    const front = (): boolean => this.tab === tab && this.project === p;
    const inTab = (t: string): string => `In "${tab.name}": ${t}`;
    if (!front()) throw new Error(`"${tab.name}" is not the tab in front, so nothing was saved.`);
    if (p.readOnly) throw new Error(inTab(`Nothing was saved. ${READ_ONLY_LIVE}`));
    const busy = this.typingWhy();
    if (busy) throw new Error(busy);
    const label = changeLabel(op, args, who);
    const j = journalOf(p.folder);
    let plan: Planned | null = null;
    let wrote = false, tried = false, readAlready = false;
    let step: UndoStep | null = null;
    let failed: unknown = null;
    try {
      await this.change(p, label, async () => {
        // (checked again in its turn: the person may have switched tabs, or started typing, meanwhile)
        if (!front()) throw new LiveSiError(`"${tab.name}" is no longer the tab in front.`);
        const again = this.typingWhy();
        if (again) throw new LiveSiError(again);
        const ids = p.idReport();
        const labels = await computeLabels(p, {}, ids).catch(() => null);
        // (and again after the labels are worked out, the last wait before writing: a window opened, another
        // tab brought forward or typing started meanwhile would have the change land under it)
        if (!front()) throw new LiveSiError(`"${tab.name}" is no longer the tab in front.`);
        const late = this.typingWhy() ?? windowBusy?.() ?? null;
        if (late) throw new LiveSiError(late);
        const planned = planChange(op, { p, ids, objects: labels ? new Set(labels.byId.keys()) : null, speciesKeys: (c) => this.speciesKeys(c, p) }, args, who);
        plan = planned;
        if (!planned.write) return;
        tried = true;
        // (whether a file was changed, not whether one was tried: a first write that failed changed nothing)
        const before = j?.written;
        step = j?.openStep ?? null;
        // (taken back if it fails part way: the person's Redo history is then given back)
        if (step) j?.mayTakeBack(step);
        try {
          await planned.write();
          // (the found m/z kept in step with the instrument's report files, as the page's box keeps it)
          if (planned.hrms) await this.saveFound(planned.hrms, p);
        } catch (e) {
          // (what is in memory may now differ from the files until they are read again below: a change
          // already waiting behind this one (a box left, a box ticked) is refused, not saved with it)
          p.revision++;
          // (and when nothing was written, read back now, in this same turn: a change asked for meanwhile, which
          // finds the compound again in its turn (a structure from the Canvas), never meets the refused value)
          if (j && j.written === before) { readAlready = true; try { await p.reload(); } catch (r) { this.readBackFailed(p, r); } }
          throw e;
        } finally {
          wrote = !j || j.written !== before;
        }
      });
    } catch (e) {
      failed = e;
    }
    const done = plan as Planned | null;
    if (failed && !wrote) {
      // (a write that failed may have changed the compound in memory before its file was refused: read back
      // from the files, so what shows, and what a later save writes, is what was saved)
      if (tried) {
        // (read back already, in the failing write's own turn of the queue, when nothing was written)
        if (!(readAlready as boolean)) await this.readBack(p);
        this.afterLiveChange(p, null, true);
      }
      if (failed instanceof LiveSiError || failed instanceof SiProjectError) throw new Error(inTab(`Nothing was saved. ${failed.message}`));
      throw failed;
    }
    if (failed) {
      // (part written: taken back whole, as Undo would, leaving nothing to Redo; else said)
      let back = false;
      // (this change's own step: the one before may have the same name, such as "Set Yield (Claude Code)")
      const mine = step as UndoStep | null;
      // (read back whether or not it was taken back, in the same turn of the queue, so nothing waiting
      // behind runs between the two with the part that failed in memory)
      const read = await this.readBack(p, async () => {
        try { back = !!j && !!mine && await p.whileSure(() => j.takeBack(mine)); } catch { back = false; }
      });
      this.afterLiveChange(p, done, true);
      const why = failed instanceof Error ? failed.message : String(failed);
      // (the project not read back: the caller is told too, as the page may not match the files and it is read-only now)
      const stale = read ? '' : ' The project could not be read back from its files, so the page may not match the files; it is read-only in Chemweave until it is closed and opened again.';
      throw new Error(inTab(back ? `Nothing was saved: the change failed partway through, and partial writes were rolled back.${stale} ${why}` : `The change failed partway through, and part of it was saved.${read ? ' Use Edit ▸ Undo (Ctrl+Z) in Chemweave to revert it.' : ''}${stale} ${why}`));
    }
    if (!done?.write) return { done: inTab(done?.said ?? 'Nothing was changed.'), changed: false };
    this.afterLiveChange(p, done, false);
    return { done: inTab(done.said), changed: true };
  }

  /**
   * After an assistant's change: what was worked out from the project is out of date. The page is
   * drawn again only when it shows a compound changed, or the project as a whole; another page
   * keeps what has the keys (and its caret), and only the tree and the warnings are drawn again.
   */
  private afterLiveChange(p: SiProject, done: Planned | null, all: boolean): void {
    if (all) this.forgetStructure(undefined, p); else if (done?.structure) this.forgetStructure(done.structure, p);
    this.kept(p).stale = true;
    if (this.project === p) {
      const pick = this.pick;
      const touched = new Set((done?.touched ?? []).map((c) => c.id));
      const whole = all || pick.kind === 'project' || pick.kind === 'warnings' || pick.kind === 'suggestions' || pick.kind === 'dashboard'
        || (pick.kind === 'compound' && touched.has(pick.id))
        || (pick.kind === 'section' && (done?.touched ?? []).some((c) => c.sectionId === pick.id));
      if (whole) this.shownKey = '';
      try { this.refresh(); } catch (e) { console.error('SI page could not be drawn', e); }
    }
    this.host.changed();
  }

  /**
   * The project read again from its files after a Live Link change failed. If that fails too, what is in
   * memory (perhaps the refused value) is never saved: the project is read-only from then on, said.
   */
  /** False when the project couldn't be read again (it is read-only now, said by readBackFailed). */
  private async readBack(p: SiProject, first?: () => Promise<void>): Promise<boolean> {
    try { await this.queued(p, async () => { await first?.(); await p.reload(); }); return true; } catch (e) { this.readBackFailed(p, e); return false; }
  }

  private readBackFailed(p: SiProject, e: unknown): void {
    p.stopSaving(`A change failed, and Chemweave could not read the project again from its files (${e instanceof Error ? e.message : String(e)}), so what it shows may not be what was saved. So that it isn't saved over them, it is read-only here now. To keep a copy, use File ▸ Save As; to go on editing, close it and open it again.`);
  }

  /** Something typed since it was last all saved (commitAll), when that was, and whether a character is being composed. */
  /** Structures of the project being drawn in the editor: they go into a page that others' changes would replace. */
  private drawings = 0;
  private draw(contents: Parameters<SiModeHost['editStructure']>[0], title: string, done: Parameters<SiModeHost['editStructure']>[2], style?: Parameters<SiModeHost['editStructure']>[3], place?: string): void {
    this.drawings++;
    let isOver = false;
    const over = (): void => { if (!isOver) { isOver = true; this.drawings--; } };
    try { this.host.editStructure(contents, title, (got) => { over(); done(got); }, style, place); } catch (e) { over(); throw e; }
  }
  /** Others' changes are being put in the project shown, or in another tab's. */
  isTakingIn = false;
  private isTyped = false;
  private typedAt = 0;
  private composing = false;
  private watchTyping(): void {
    // (a comment being written in the Reviewing Pane is nothing of the project yet)
    // (nor a search box: Find in the Live Preview types nothing into the project, and typing in one
    // would have the page ask about work that was never a change)
    const isOwn = (e: Event): boolean => e.target instanceof Element && !!(e.target.closest('.si-review') || e.target.closest('.doc-find') || e.target.matches('input[type="search"]'));
    // (the ribbon as well as the pane: the Cover Page's spacing boxes are in the ribbon)
    for (const root of [this.pane, this.ribbon]) {
      root.addEventListener('input', (e) => { if (isOwn(e)) return; this.isTyped = true; this.typedAt = Date.now(); }, true);
      root.addEventListener('compositionstart', (e) => { if (!isOwn(e)) this.composing = true; }, true);
      root.addEventListener('compositionend', () => { this.composing = false; }, true);
    }
  }

  /**
   * Save what was typed in a project once the typing has stopped, so that what is not a change
   * (typed and taken back, or typed in a search box) doesn't hold up others' changes for ever.
   * `isAuto`: AutoSave is on; without it, a plain box being typed in waits until it is left.
   * True when it did: the next look goes on from there.
   */
  settleTyping(p: SiProject, isAuto: boolean): boolean {
    if (this.project !== p || !this.isTyped || this.composing || Date.now() - this.typedAt < TYPING_REST_MS) return false;
    const at = document.activeElement;
    if (!isAuto && at instanceof HTMLElement && this.pane.contains(at) && at.matches('input:not([type="search"]), textarea')) return false;
    void this.commitAll();
    return true;
  }

  /**
   * What a shared project needs of the page (src/si/share/live.ts). `isAsked`: the person asked
   * for it (Ctrl+S), so what was typed is saved already and only what is typed since holds it up;
   * by itself, others' changes wait until the typing stops, a table or figure is left and no
   * window is open that has a page of the project in hand.
   */
  screenOf(p: SiProject, isAsked: () => boolean): Screen {
    return {
      isBusy: () => {
        if (this.project !== p) return false;
        if (this.isTyped || this.composing || (this.undos > 0 && !this.acting) || this.drawings > 0) return true;
        if (isAsked()) return false;
        const at = document.activeElement;
        return Date.now() - this.typedAt < TYPING_REST_MS || !!document.querySelector('dialog[open]') || [...this.tables, ...this.figures].some((t) => t.el.contains(at) && this.typingWhy() !== null);
      },
      put: (put) => this.takeIn(p, put),
    };
  }

  /** `put` writes others' changes into the project's files, in its queue; when it did, the project is read again and what shows is drawn again, with what has the keys kept. */
  async takeIn(p: SiProject, put: () => Promise<boolean>): Promise<void> {
    await this.queued(p, async () => {
      const hold = this.project === p ? this.holdPlace() : null;
      let isIn = false;
      try {
        try {
          await p.takeIn(async () => (isIn = await put()));
        } catch (e) {
          if (!isIn) throw e;
          p.stopSaving(`Others’ changes were put in, but Chemweave could not read the project again from its files (${e instanceof Error ? e.message : String(e)}), so what it shows may not be what is saved. So that it isn't saved over them, it is read-only here now. To keep a copy, use File ▸ Save As; to go on editing, close it and open it again.`);
        }
        if (!isIn) return;
        this.isTakingIn = true;
        try { journalOf(p.folder)?.changedUnder(); } finally { this.isTakingIn = false; }
        this.forgetStructure(undefined, p);
        this.kept(p).stale = true;
        if (this.project !== p) return;
        this.shownKey = '';
        try { this.refresh(); } catch (e) { console.error('SI page could not be drawn', e); }
        void this.loadDictionary(true);
        this.host.changed();
      } finally {
        await hold?.(isIn);
      }
    });
  }

  /**
   * Keeps what is typed while the page is about to be drawn again, and gives back what puts the
   * keys, the selection and the scrolled place where they were, then types it. (renderPage keeps
   * a plain box's own.)
   */
  private holdPlace(): (isDrawn: boolean) => Promise<void> {
    const top = this.page.scrollTop, typed: { again: () => void; el: Element | null; key?: string }[] = [], p = this.project;
    const rich = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>('.si-rich') : null;
    const boxes = (): [string, HTMLElement][] => {
      const seen = new Map<string, number>();
      return [...this.page.querySelectorAll<HTMLElement>('.si-rich')].map((e) => {
        const base = `${e.closest<HTMLElement>('[data-key]')?.dataset.key ?? ''}|${e.getAttribute('aria-label') ?? ''}|${e.className}`, n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        return [`${base}#${n}`, e];
      });
    };
    const key = rich && this.page.contains(rich) ? boxes().find(([, e]) => e === rich)?.[0] : undefined, at = key !== undefined ? selectionIn(rich!) : null;
    // (what a box is known by once the page is drawn again)
    const boxOf = (e: Element | null): Element | null => e?.closest('.si-rich, input, textarea') ?? null;
    const nameOf = (e: Element): string | undefined => [...boxes(), ...focusKeys(this.pane)].find(([, x]) => x === e)?.[0];
    const hold = (e: InputEvent): void => {
      if (!e.cancelable) return;
      const again = typedAgain(e), el = boxOf(e.target instanceof Element ? e.target : null);
      if (again) { e.preventDefault(); typed.push({ again, el, key: el ? nameOf(el) : undefined }); }
    };
    this.pane.addEventListener('beforeinput', hold, true);
    return async (isDrawn) => {
      try {
        // (another tab shows by now: its page stays as it is)
        if (!isDrawn || this.project !== p) return;
        this.page.scrollTop = top;
        if (key === undefined) return;
        // (a table's boxes come once its file is read: a moment, not for ever)
        let back: HTMLElement | undefined;
        for (let i = 0; i < 40 && !(back = boxes().find(([k]) => k === key)?.[1]); i++) await new Promise((r) => setTimeout(r, 25));
        if (!back) return;
        // (its text may still be being read: a moment, not for ever)
        for (let i = 0; i < 40 && back.isConnected && back.getAttribute('aria-busy'); i++) await new Promise((r) => setTimeout(r, 25));
        if (this.project !== p) return;
        this.page.scrollTop = top;
        // (the person went on to something else meanwhile)
        const now = document.activeElement;
        if (!back.isConnected || (now && now !== document.body && now !== rich)) return;
        back.focus({ preventScroll: true });
        if (at) selectIn(back, at);
      } finally {
        this.pane.removeEventListener('beforeinput', hold, true);
        const at = document.activeElement, isBox = at instanceof HTMLElement && this.pane.contains(at) && (at.isContentEditable || at.matches('input, textarea'));
        // (only in the box they were for: the person may have gone on to another one)
        const into = isBox && this.project === p ? boxOf(at) : null, name = into && typed.length ? nameOf(into) : undefined;
        let lost = false;
        for (const t of typed) if (into && (t.el === into || (t.key !== undefined && t.key === name))) t.again(); else lost = true;
        if (lost) this.host.flash('Someone else’s changes came in just as you typed, and the box is gone or another one is in use, so the last keys were not put in. Type them again.', 7000);
      }
    };
  }

  /** `f` in a project's queue: after the changes on their way, before any made later. */
  private queued<T>(p: SiProject, f: () => Promise<T>): Promise<T> {
    const k = this.kept(p);
    const run = k.queue.then(f);
    k.queue = run.then(() => {}, () => {});
    return run;
  }

  /** The project shown became read-only while open: its page's fields are locked where they are (what is typed in them stays, to be copied). */
  readOnlyNow(p: SiProject): void {
    if (this.project !== p) return;
    this.lockPage();
    try { this.refresh(); } catch (e) { console.error('SI page could not be drawn', e); }
  }

  private lockPage(): void {
    if (!this.project?.readOnly) return;
    this.lockFields(this.page);
    this.page.querySelector('.si-sheet')?.classList.add('si-read-only');
    this.lockAll(this.page);
    // (a page drawn before the project became read-only: its cover page's buttons, and the lock on what is drawn a moment later, as renderPage makes them)
    if (this.front?.el.isConnected) for (const x of this.front.el.querySelectorAll<HTMLButtonElement>('button')) x.disabled = true;
    // (the cover page's spacing boxes, on the ribbon's Cover Page tab, outside the page)
    for (const x of this.ribbon.querySelectorAll<HTMLInputElement>('[data-si-cover-spacing] input')) x.disabled = true;
    this.watchReadOnly();
  }

  /** Parts of a page drawn a moment later, a scheme's boxes or a table's cells, are locked as they come (a read-only project). */
  private watchReadOnly(): void {
    this.readOnlyWatch ??= new MutationObserver((records) => {
      if (!this.project?.readOnly) return;
      for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement) this.lockAll(n);
    });
    // (observing the page again only sets its options: a disconnect first would drop the records queued and not yet looked at)
    this.readOnlyWatch.observe(this.page, { childList: true, subtree: true });
  }

  /** Locks what is added to the page of a project open read-only (renderPage). */
  private readOnlyWatch: MutationObserver | null = null;

  /** Every box under `root` locked (a read-only project), except controls that only change what is shown (`data-si-view`). */
  private lockAll(root: HTMLElement): void {
    // (text boxes are read-only rather than disabled, so their text can still be selected and copied, and reached with Tab)
    const typed = new Set(['text', 'search', 'number', 'email', 'url', 'tel', '']);
    for (const x of [root, ...root.querySelectorAll<HTMLElement>('input, select, textarea')]) {
      if (!(x instanceof HTMLInputElement || x instanceof HTMLSelectElement || x instanceof HTMLTextAreaElement) || x.closest('[data-si-view]')) continue;
      if (x instanceof HTMLTextAreaElement || (x instanceof HTMLInputElement && typed.has(x.getAttribute('type') ?? ''))) x.readOnly = true;
      else x.disabled = true;
    }
    for (const x of [root, ...root.querySelectorAll<HTMLElement>('.si-rich, [contenteditable="true"]')]) {
      if (!x.matches('.si-rich, [contenteditable="true"]')) continue;
      x.contentEditable = 'false';
      // (a box that can be focused is one the ribbon's Copy and Select All know of: its text is read and copied)
      if (x.matches('.si-rich') && !x.hasAttribute('tabindex')) x.tabIndex = 0;
    }
  }

  /**
   * A plain input saved as it is typed in: 0.7 s after the last key (`live`), when it is left,
   * and by commitAll (a tab switched or closed, the window closing) while it still has the keys.
   * Inputs whose change draws the page again are not `live`. Gives a way to show the value as it was
   * saved (held within its limits), which is then what a change is told from.
   */
  private bind(input: HTMLInputElement, save: () => void, live = true): (saved: string) => void {
    let last = input.value;
    let timer = 0;
    const flush = (): void => {
      clearTimeout(timer);
      timer = 0;
      if (input.value === last) return;
      last = input.value;
      savingField(input);
      this.boxSaving = { input, value: input.value };
      try { save(); } finally { this.boxSaving = null; }
    };
    if (live) input.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(flush, 700); });
    input.addEventListener('change', flush);
    this.flushers.push(flush);
    const show = (saved: string): void => { last = saved; input.value = saved; };
    this.bound.set(input, show);
    return show;
  }
  /** How each box saved as it is typed in (bind) shows a value saved some other way. */
  private bound = new WeakMap<HTMLInputElement, (saved: string) => void>();
  /** A box shows a value that is saved already (filled in from a report, or by a button beside it). */
  private showSaved(input: HTMLInputElement, saved: string): void {
    const show = this.bound.get(input);
    if (show) show(saved); else input.value = saved;
  }

  /** A read-only project's fields can be read and copied, not changed. */
  private lockFields(root: HTMLElement): void {
    if (!this.project?.readOnly) return;
    // (text boxes read-only, not disabled: their text can still be selected and copied)
    const typed = new Set(['text', 'search', 'number', 'email', 'url', 'tel', '']);
    for (const x of root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('.si-fields input, .si-fields select, .si-fields .si-mini, .si-fields .si-x, .si-name-input, .si-gp input, .si-gp button:not(.si-gp-view), .si-spectra-row input, .si-spectra-row select, .si-iddlg input, .si-iddlg button, .si-fielddlg input, .si-fielddlg button')) {
      if (x instanceof HTMLInputElement && typed.has(x.getAttribute('type') ?? '')) x.readOnly = true;
      else x.disabled = true;
    }
    for (const x of root.querySelectorAll<HTMLElement>('.si-fields .si-rich, .si-gp .si-rich')) x.contentEditable = 'false';
  }

  private key(e: KeyboardEvent): void {
    const inText = (e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]');
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); void this.run('new-compound'); return; }
    if (e.key === 'F7' && !e.shiftKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); void this.run('spelling'); return; }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); this.toggleLive(); return; }
    // (Find and Go To from anywhere in the pane; the Live Preview takes its own Ctrl+F first)
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && !e.defaultPrevented && ['f', 'g', 'h'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      void this.run(({ f: 'find', g: 'go-to', h: 'replace' } as Record<string, string>)[e.key.toLowerCase()]);
      return;
    }
    // (in a text box or a list, Alt and the arrows are the box's own keys)
    if (inText) return;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); void this.run(e.key === 'ArrowUp' ? 'move-up' : 'move-down'); return; }
    // (Left folds the row picked, or goes to the row it is under; Right unfolds it, or goes to its first row)
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && this.tree.contains(e.target as Node)) {
      const rows = [...this.tree.querySelectorAll<HTMLElement>('.si-row')];
      const at = rows.findIndex((r) => r.classList.contains('on'));
      const r = rows[at];
      if (!r) return;
      e.preventDefault();
      const open = r.getAttribute('aria-expanded');
      const sel = JSON.parse(r.dataset.sel!) as Pick;
      const depth = (x: HTMLElement): number => parseFloat(x.style.paddingLeft) || 0;
      if (e.key === 'ArrowLeft') {
        if (open === 'true') { this.fold(sel, true); return; }
        for (let i = at - 1; i >= 0; i--) if (depth(rows[i]) < depth(r)) { rows[i].click(); break; }
      } else {
        if (open === 'false') { this.fold(sel, false); return; }
        if (open === 'true') rows[at + 1]?.click();
      }
      this.tree.querySelector<HTMLElement>('.si-row.on')?.focus();
      return;
    }
    // (from the tree only: in the page the arrows scroll it, and a button or list there keeps its own keys)
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.tree.contains(e.target as Node)) {
      const rows = [...this.tree.querySelectorAll<HTMLElement>('.si-row')];
      const at = rows.findIndex((r) => r.classList.contains('on'));
      const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowUp' ? -1 : 1)))];
      if (next) { e.preventDefault(); next.click(); this.tree.querySelector<HTMLElement>('.si-row.on')?.focus(); }
    }
  }

  /** Home ▸ Delete (Delete in the tree): the selected compound, scheme page or section goes to the project's Trash, after asking. */
  private async deletePicked(): Promise<void> {
    const p = this.project!;
    const pick = this.pick;
    const yes = (title: string, text: string): Promise<boolean> => askChoice(title, `${text} Project ▸ Trash can put it back.`, [{ value: 'keep', label: 'Cancel' }, { value: 'delete', label: 'Delete', primary: true }], 'keep').then((x) => x === 'delete');
    if (pick.kind === 'compound') {
      const c = p.compound(pick.id);
      const k = c.schemeId ? p.scheme(c.schemeId) : null;
      if (!(await yes('Delete Compound', `Move ${this.idOf(c)} ${compoundName(c) || 'unnamed compound'} to the project's Trash? The compounds after it take the IDs before them.${k ? ' Its box in the scheme keeps a copy of its structure.' : ''}`))) return;
      const sec = p.section(c.sectionId);
      const list: { kind: 'compound' | 'scheme'; id: string }[] = k ? k.children : sec.items;
      const i = list.indexOf(c);
      await this.act(async () => {
        await p.deleteCompound(c.id);
        const next = list[Math.min(i, list.length - 1)];
        this.pick = next ? { kind: next.kind, id: next.id } : k ? { kind: 'scheme', id: k.id } : { kind: 'section', id: sec.id };
      });
      return;
    }
    if (pick.kind === 'scheme') {
      const k = p.scheme(pick.id);
      const n = k.children.length;
      if (!(await yes('Delete Scheme Page', `Move the scheme page “${String(k.data.name || 'Scheme')}”${n ? ` with its ${n} compound page${n > 1 ? 's' : ''}` : ''} to the project's Trash?`))) return;
      const sec = p.section(k.sectionId);
      const i = sec.items.indexOf(k);
      await this.act(async () => {
        await p.deleteScheme(k.id);
        const next = sec.items[Math.min(i, sec.items.length - 1)];
        this.pick = next ? { kind: next.kind, id: next.id } : { kind: 'section', id: sec.id };
      });
      return;
    }
    if (pick.kind === 'section') {
      const sec = p.section(pick.id);
      const held = p.sectionHeld(sec);
      if (held) { this.host.flash(held, 8000); return; }
      const subs = p.subtree(sec).length - 1;
      const comps = compoundsUnder(p, sec.id);
      const what = [subs ? `${subs} sub-section${subs > 1 ? 's' : ''}` : '', comps ? `${comps} compound${comps > 1 ? 's' : ''}` : ''].filter(Boolean).join(' and ');
      if (!(await yes('Delete Section', `Move the section “${sec.name}”${what ? ` with its ${what}` : ''} to the project's Trash?`))) return;
      // (an X-ray structure printed under its compound: the next one there, else the compound)
      const under = [...p.anchored].find(([, l]) => l.includes(sec));
      const list = under ? under[1] : sec.parentId ? p.section(sec.parentId).children : p.top;
      const i = list.indexOf(sec);
      await this.act(async () => {
        await p.deleteSection(sec.id);
        const next = list[Math.min(i, list.length - 1)];
        this.pick = next ? { kind: 'section', id: next.id } : under ? { kind: 'compound', id: under[0] } : sec.parentId ? { kind: 'section', id: sec.parentId } : { kind: 'project' };
      });
      return;
    }
    this.host.flash('Select a compound, scheme page or section to delete.');
  }

  /** Home ▸ Duplicate: copies of the selected compound or scheme page, with the fields chosen. */
  private async duplicate(): Promise<void> {
    const p = this.project!;
    const pick = this.pick;
    if (pick.kind !== 'compound' && pick.kind !== 'scheme') { this.host.flash('Select a compound or scheme page to duplicate.'); return; }
    const c = pick.kind === 'compound' ? p.compound(pick.id) : null;
    const k = pick.kind === 'scheme' ? p.scheme(pick.id) : null;
    const sources = c ? [c] : k!.children;
    const fields = new Map<string, FieldDef>(), never = new Map<string, string>();
    for (const x of sources) {
      for (const d of copyableFields(x)) if (!fields.has(d.key)) fields.set(d.key, d);
      for (const d of neverCopiedFields(x)) never.set(d.key, d.label);
    }
    const what = c ? `${this.idOf(c)} ${compoundName(c) || 'unnamed compound'}`.trim() : `“${String(k!.data.name || 'Scheme')}”`;
    const got = await ask(`Duplicate ${c ? 'Compound' : 'Scheme Page'}`, [
      { name: 'copies', label: 'Number of copies', value: '1', type: 'number', min: 1, max: MAX_COPIES },
      { name: 'place', label: 'Where the copies go', value: 'end', options: [{ value: 'end', label: 'At the end of the section (nothing is renumbered)' }, { value: 'after', label: c?.schemeId ? 'Right after the scheme page (later IDs move up)' : 'Right after the original (later IDs move up)' }] },
      ...(fields.size ? [{ name: '_h', label: 'Copy the contents of these fields', value: '', type: 'heading' as const, help: 'Copies get the same fields; the ones not checked start empty.' }] : []),
      ...[...fields.values()].map((d) => ({ name: `f:${d.key}`, label: d.label, value: 'true', type: 'checkbox' as const })),
    ], { ok: 'Duplicate', note: `Copies of ${what}${k ? ' with its drawing and its compounds' : ''}.${never.size ? ` Never copied: ${[...never.values()].join(', ')}, the manual ID and flags (they belong to the original).` : ' Never copied: attached files, the manual ID and flags.'}` });
    if (!got) return;
    const keys = [...fields.keys()].filter((key) => got[`f:${key}`] === 'true');
    await this.act(async () => {
      const n = checkCopies(Math.round(Number(got.copies)));
      const place = got.place === 'after' ? 'after' : 'end';
      const made = c ? await duplicateCompound(p, c, keys, n, place) : await duplicateScheme(p, k!, keys, n, place);
      if (made[0]) this.pick = { kind: made[0].kind, id: made[0].id };
      this.host.flash(`Made ${made.length} cop${made.length === 1 ? 'y' : 'ies'} of ${what}.`);
    });
  }

  /** Home ▸ Rename (F2 in the tree): the selected section or scheme page. */
  private async renamePicked(): Promise<void> {
    const p = this.project!;
    const pick = this.pick;
    if (pick.kind === 'compound') { this.host.flash('A compound’s name is its Name field, on its page.'); return; }
    if (pick.kind !== 'section' && pick.kind !== 'scheme') { this.host.flash('Select a section or scheme page to rename.'); return; }
    const k = pick.kind === 'scheme' ? p.scheme(pick.id) : null;
    const sec = pick.kind === 'section' ? p.section(pick.id) : null;
    const now = k ? String(k.data.name || '') : sec!.name;
    const got = await ask(k ? 'Rename Scheme Page' : 'Rename Section', [{ name: 'name', label: 'Name', value: now }], { ok: 'Rename' });
    if (!got || !got.name.trim() || got.name.trim() === now) return;
    await this.act(async () => {
      if (k) await renameScheme(p, k, got.name); else await p.renameSection(sec!.id, got.name);
    });
    this.shownKey = '';
    this.refresh();
  }

  /** A compound of a scheme page moved off it, to right after the scheme page (its box keeps a copy of its structure). */
  private async moveOutOfScheme(id: string): Promise<void> {
    const p = this.project!;
    const c = p.compound(id);
    if (!c.schemeId) return;
    const k = p.scheme(c.schemeId);
    const sec = p.section(k.sectionId);
    await p.moveCompound(c.id, sec.id, sec.items.indexOf(k) + 1);
    this.pick = { kind: 'compound', id: c.id };
  }

  /** Insert ▸ Change to Reaction Scheme…: the selected compound becomes the product of a new scheme page in its place. */
  private async toScheme(): Promise<void> {
    const p = this.project!;
    const pick = this.pick;
    const c = pick.kind === 'compound' ? p.compound(pick.id) : null;
    if (!c) { this.host.flash('Select a compound page to change to a reaction scheme.'); return; }
    if (c.schemeId) { this.host.flash('This compound is already on a scheme page.'); return; }
    const go = await askChoice('Change to Reaction Scheme', `Make a scheme page for ${this.idOf(c)} ${compoundName(c) || 'this compound'}? The compound becomes the product of the scheme's first step (its data and ID are kept). You can then draw the scheme and add the other compounds in it.`, [{ value: 'no', label: 'Cancel' }, { value: 'yes', label: 'Change', primary: true }], 'no');
    if (go !== 'yes') return;
    await this.act(async () => { const k = await p.convertToScheme(c.id); this.pick = { kind: 'scheme', id: k.id }; });
  }

  /** Project ▸ Move To: a compound or scheme page to another Data section (a compound also into or out of a scheme page); a section into a Custom section, or to the top level. */
  private async moveTo(onlySchemes = false): Promise<void> {
    const p = this.project!;
    const pick = this.pick;
    if (onlySchemes && pick.kind !== 'compound') { this.host.flash('Select a compound to move into a scheme page.'); return; }
    if (pick.kind === 'compound' || pick.kind === 'scheme') {
      const item = pick.kind === 'compound' ? p.compound(pick.id) : p.scheme(pick.id);
      const options: { value: string; label: string }[] = [];
      if (item.kind === 'compound' && item.schemeId && !onlySchemes) options.push({ value: `out:${item.schemeId}`, label: `Out of the scheme (after the scheme page, in “${p.section(item.sectionId).name}”)` });
      for (const x of p.dataSections) if (x.id !== item.sectionId && !onlySchemes) options.push({ value: `s:${x.id}`, label: `The Data section “${x.name}”` });
      if (item.kind === 'compound') for (const k of p.schemes) if (k.id !== item.schemeId) options.push({ value: `k:${k.id}`, label: `The scheme page “${String(k.data.name || 'Scheme')}” (${p.section(k.sectionId).name})` });
      if (!options.length) { this.host.flash(onlySchemes ? 'There is no other scheme page to move it into (Insert ▸ Scheme Page makes one).' : 'There is no other Data section to move it to.'); return; }
      const got = await ask(onlySchemes ? 'Move Into Scheme' : 'Move To', [{ name: 'to', label: 'Move to', value: options[0].value, options }], { ok: 'Move', note: 'It goes at the end there; compound IDs follow the new order. A compound leaving a scheme page leaves a copy of its structure in the box that showed it; one moved into a scheme page is listed after the compounds its boxes show.' });
      if (!got) return;
      const [how, id] = [got.to.slice(0, got.to.indexOf(':')), got.to.slice(got.to.indexOf(':') + 1)];
      if (how === 'out') { await this.act(() => this.moveOutOfScheme(item.id)); return; }
      if (how === 'k') { const k = p.scheme(id); await this.act(() => p.moveCompound(item.id, k.sectionId, k.children.length, k.id)); return; }
      const to = p.section(id);
      await this.act(() => (item.kind === 'compound' ? p.moveCompound(item.id, to.id, to.items.length) : p.moveScheme(item.id, to.id, to.items.length)));
      return;
    }
    if (pick.kind === 'section') {
      const sec = p.section(pick.id);
      // (an X-ray structure printed under its compound: the top level is a move for it too)
      const under = isAnchored(sec);
      const inside = new Set(p.subtree(sec).map((x) => x.id));
      const height = (x: SiSection): number => 1 + Math.max(0, ...x.children.map(height));
      const options = [{ value: '', label: 'The top level' }, ...p.sections.filter((x) => x.type === 'text' && !inside.has(x.id) && x.id !== sec.parentId && p.depth(x) + height(sec) <= MAX_SECTION_DEPTH).map((x) => ({ value: x.id, label: `Inside “${x.name}”` }))].filter((o) => o.value || sec.parentId || under);
      if (!options.length) { this.host.flash('There is no Custom section this section can go into (sections go at most 3 levels deep).'); return; }
      const got = await ask('Move To', [{ name: 'to', label: 'Where', value: options[0].value, options }], { ok: 'Move', note: under ? 'It is printed under its compound now. It goes at the end there, as a section of its own.' : 'It goes at the end, with its sub-sections.' });
      if (!got) return;
      const list = got.to ? p.section(got.to).children : p.top;
      await this.act(() => p.moveSection(sec.id, list.length, got.to || null));
      return;
    }
    this.host.flash('Select a compound, scheme page or section to move.');
  }

  /** A tree row's right-click menu, F2 and Delete keys, and dragging it to another place. */
  private treeRowActions(r: HTMLElement, sel: Pick): void {
    r.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (JSON.stringify(sel) !== JSON.stringify(this.pick)) this.go(sel);
      this.treeMenu(sel, e.clientX, e.clientY);
    });
    r.addEventListener('keydown', (e) => {
      if (e.key === 'F2') { e.preventDefault(); void this.run('rename'); }
      else if (e.key === 'Delete') { e.preventDefault(); void this.run('delete'); }
    });
    if (this.project?.readOnly) return;
    r.draggable = true;
    r.addEventListener('dragstart', (e) => {
      SiMode.dragging = sel;
      e.dataTransfer?.setData('application/x-chemweave-si-row', JSON.stringify(sel));
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      r.classList.add('si-dragging');
    });
    r.addEventListener('dragend', () => { SiMode.dragging = null; r.classList.remove('si-dragging'); this.clearDrop(); });
    const place = (e: DragEvent) => {
      const drag = SiMode.dragging;
      if (!drag) return null;
      const box = r.getBoundingClientRect();
      return this.dropPlace(drag, sel, (e.clientY - box.top) / Math.max(1, box.height));
    };
    r.addEventListener('dragover', (e) => {
      const got = place(e);
      this.clearDrop();
      if (!got) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      r.classList.add(`si-drop-${got.where}`);
    });
    r.addEventListener('dragleave', () => r.classList.remove('si-drop-before', 'si-drop-after', 'si-drop-in'));
    r.addEventListener('drop', (e) => {
      const got = place(e);
      this.clearDrop();
      if (!got) return;
      e.preventDefault();
      const moved = SiMode.dragging!;
      SiMode.dragging = null;
      void this.act(async () => { await got.run(); this.pick = moved; });
    });
  }
  private static dragging: Pick | null = null;
  private clearDrop(): void {
    for (const x of this.tree.querySelectorAll('.si-drop-before, .si-drop-after, .si-drop-in')) x.classList.remove('si-drop-before', 'si-drop-after', 'si-drop-in');
  }

  /** The tree's right-click menu for a row (it is picked first). */
  private treeMenu(sel: Pick, x: number, y: number): void {
    const p = this.project!;
    const ro = p.readOnly;
    const items: ([string, () => void, boolean?] | null)[] = [];
    const run = (cmd: string) => (): void => { void this.run(cmd); };
    if (sel.kind === 'section') {
      const sec = p.section(sel.id);
      if (sec.type === 'data') items.push(['New Compound', run('new-compound'), !ro], ['New Scheme Page', run('new-scheme'), !ro], null);
      items.push(['New Section…', run('new-section'), !ro], null);
      items.push(['Rename…', run('rename'), !ro], ['Move Up', run('move-up'), !ro], ['Move Down', run('move-down'), !ro], ['Move To…', run('move-to'), !ro], null, ['Delete', run('delete'), !ro && sec.type !== 'spectra']);
    } else if (sel.kind === 'compound' || sel.kind === 'scheme') {
      const inScheme = sel.kind === 'compound' && !!p.compound(sel.id).schemeId;
      if (sel.kind === 'scheme') items.push(['Rename…', run('rename'), !ro]);
      items.push(['Duplicate…', run('duplicate'), !ro], null);
      items.push(['Move Up', run('move-up'), !ro], ['Move Down', run('move-down'), !ro], ['Move To…', run('move-to'), !ro]);
      if (inScheme) items.push(['Move Out of Scheme', run('out-of-scheme'), !ro]);
      else if (sel.kind === 'compound') items.push(['Change to Reaction Scheme…', run('to-scheme'), !ro]);
      items.push(null, ['Delete', run('delete'), !ro]);
    } else return;
    items.push(null, ['Expand All', () => this.foldAll(false)], ['Collapse All', () => this.foldAll(true)]);
    items.push(null, ['Trash…', run('trash')]);
    popupMenu(x, y, items);
  }

  /**
   * Where a row dragged in the tree would go if dropped on `target` at `frac` of its height:
   * before or after it, or (a section on a Custom section's middle, an item on a Data section) inside it.
   */
  private dropPlace(drag: Pick, target: Pick, frac: number): { where: 'before' | 'after' | 'in'; run: () => Promise<void> } | null {
    const p = this.project!;
    if (JSON.stringify(drag) === JSON.stringify(target)) return null;
    if (drag.kind === 'section' && target.kind === 'section') {
      const s = p.section(drag.id), t = p.section(target.id);
      // (an X-ray structure printed under its compound can be dragged to a place of its own in the tree, as with Move To; nothing goes beside one)
      if (isAnchored(t)) return null;
      if (p.subtree(s).includes(t)) return null;
      const height = (x: SiSection): number => 1 + Math.max(0, ...x.children.map(height));
      const canIn = t.type === 'text' && p.depth(t) + height(s) <= MAX_SECTION_DEPTH;
      const where = canIn && frac > 0.3 && frac < 0.7 ? 'in' : frac < 0.5 ? 'before' : 'after';
      if (where === 'in') return { where, run: () => p.moveSection(s.id, t.children.length, t.id) };
      const parent = t.parentId ? p.section(t.parentId) : null;
      if (parent && p.depth(parent) + height(s) > MAX_SECTION_DEPTH) return null;
      const list = parent ? parent.children : p.top;
      const at = list.indexOf(t) + (where === 'after' ? 1 : 0);
      return { where, run: () => p.moveSection(s.id, at, parent?.id ?? null) };
    }
    if (drag.kind === 'compound' || drag.kind === 'scheme') {
      const item = drag.kind === 'compound' ? p.compound(drag.id) : p.scheme(drag.id);
      const move = (to: string, at: number, scheme: string | null = null) => (): Promise<void> => (item.kind === 'compound' ? p.moveCompound(item.id, to, at, scheme) : p.moveScheme(item.id, to, at));
      if (target.kind === 'section') {
        const t = p.section(target.id);
        return t.type === 'data' ? { where: 'in', run: move(t.id, t.items.length) } : null;
      }
      if (target.kind === 'compound' || target.kind === 'scheme') {
        const t = target.kind === 'compound' ? p.compound(target.id) : p.scheme(target.id);
        // a compound dropped on the middle of a scheme page's row goes into it (after its compounds)
        if (item.kind === 'compound' && t.kind === 'scheme') {
          // (a scheme page's own compounds are listed right under its row: a drop on the row's lower part
          // goes into the scheme, never past its compounds; one of its own compounds stays where it is)
          const low = t.children.length ? frac >= 0.3 : frac > 0.3 && frac < 0.7;
          if (low) return item.schemeId === t.id ? null : { where: 'in', run: move(t.sectionId, t.children.length, t.id) };
        }
        const where = frac < 0.5 ? 'before' : 'after';
        if (t.kind === 'compound' && t.schemeId) {
          // among a scheme page's compounds (only compounds go there)
          if (item.kind !== 'compound') return null;
          const k = p.scheme(t.schemeId);
          return { where, run: move(k.sectionId, k.children.indexOf(t) + (where === 'after' ? 1 : 0), k.id) };
        }
        const sec = p.section(t.sectionId);
        return { where, run: move(sec.id, sec.items.indexOf(t) + (where === 'after' ? 1 : 0)) };
      }
    }
    return null;
  }

  /** Compile the project into a document (SI Assistant's layout), opened in a tab of its own; what was left out is said after. */
  /** A compile is under way (a second one waits for it). */
  private compiling = false;

  private async compile(pdf: boolean): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (this.compiling) { this.host.flash('The SI is being compiled already.'); return; }
    // (the SI page's flags go in as Word comments only when asked for, each time: they are notes for the authors)
    const open = p.allFlags().filter((x) => !x.resolved);
    const flags = open.filter((x) => x.isFlag).length, notes = open.length - flags;
    let flagComments = false;
    if (open.length) {
      const what = [flags ? `${flags} flag${flags === 1 ? '' : 's'} for checking` : '', notes ? `${notes} comment${notes === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ');
      const one = open.length === 1;
      const pick = await askChoice(pdf ? 'Compile to PDF' : 'Compile', `The SI has ${what}. Put ${one ? 'it' : 'them'} in as Word comments on the text ${one ? 'it is' : 'they are'} about, with ${one ? 'its' : 'their'} replies?`, [{ value: 'with', label: 'Include Comments', primary: true }, { value: 'without', label: 'Leave Out' }, { value: 'cancel', label: 'Cancel' }], 'cancel');
      if (pick === 'cancel') return;
      flagComments = pick === 'with';
    }
    if (this.compiling || this.project !== p) return;
    this.compiling = true;
    // a window with how far along it is and Cancel: a large SI takes a while
    let progress: typeof import('./si-progress');
    try { progress = await import('./si-progress'); } catch (e) {
      this.compiling = false;
      this.host.flash(`Could not compile the SI: ${e instanceof Error ? e.message : String(e)}`, 6000);
      return;
    }
    const { compileProgress, CompileCancelled } = progress;
    const bar = compileProgress(pdf ? 'Compile to PDF' : 'Compile', ['Reading the project…', 'Laying out the pages…', ...(pdf ? ['Writing the PDF…'] : [])]);
    let got;
    try {
      // (what is being typed, and every save on its way, is in the folder before it is read)
      await this.commitAll();
      got = await compileSi(p, {
        contentsOf: (m) => this.host.contentsOf(m), sizeOf: (c) => this.host.sizeOf(c), facts: (m) => this.host.siFacts(m),
        pdfPages: (b, most) => import('../render/pdf-page').then((m) => m.pdfPages(b, most)),
        contentBox: (src) => import('../render/pdf-page').then((m) => m.pictureContentBox(src)),
        inkMap: (src) => import('../render/pdf-page').then((m) => m.pictureInkMap(src)),
        progress: (done, total, text) => bar.at(done, total, text),
        editPicture: (name, b, e) => import('./si-crop').then((m) => m.editedPicture(name, b, e)),
        cellWidths: (d, t) => import('../document/fit-columns').then((m) => m.measuredCellWidths(d, t)),
      }, undefined, { flagComments });
    } catch (e) {
      bar.close();
      this.compiling = false;
      if (e instanceof CompileCancelled) { this.host.flash('Compile canceled: nothing was made.', 3000); return; }
      this.host.flash(`Could not compile the SI: ${e instanceof Error ? e.message : String(e)}`, 6000);
      return;
    }
    try {
      // (laying the pages out can't be stopped part way)
      bar.step(2);
      bar.canCancel(false);
      await bar.at(0, 0);
      if (pdf) {
        let writing = false;
        await this.host.openCompiled(got.doc, `${p.title} SI`, true, {
          hide: () => bar.hide(),
          show: () => { bar.show(); if (!writing) { writing = true; bar.step(3); bar.canCancel(true); } },
          progress: (done, total) => bar.at(done, total, `Writing the PDF: page ${Math.min(done + 1, total)} of ${total}`),
          get cancelled() { return bar.cancelled; },
        });
      } else await this.host.openCompiled(got.doc, `${p.title} SI`, false);
    } finally {
      bar.close();
      this.compiling = false;
    }
    const unsure = suggestionsOf(p).length;
    if (unsure) this.host.flash(`${unsure} undecided ${unsure === 1 ? 'value was' : 'values were'} left blank in the SI.`, 9000, { label: 'Review', run: () => { if (this.project === p) this.reviewSuggestions(); } });
    if (got.notes.length) {
      await ask('Compile Notes', [], { noCancel: true, ok: 'Close', note: `The SI was compiled with ${got.notes.length === 1 ? '1 note' : `${got.notes.length} notes`}:`, points: got.notes });
    }
  }

  /**
   * SI Project ▸ Import SI…: a Word or PDF SI read, its general procedures, compounds, sections,
   * figures, tables and references shown in the review window, and what is kept written into
   * this project (or a new one) as one Undo step (SI Assistant's File ▸ Import SI…).
   */
  /** An SI is being imported (read, reviewed or written): a second import waits for it. */
  private importing = false;

  /** Insert ▸ Import with AI: the guide for an AI assistant copied, and the note for AI assistants (AGENTS.md) written in the project (si/ai-guide.ts). */
  private async aiImport(p: SiProject): Promise<void> {
    const { guideToCopy, loadAiGuide, writeAiNotes } = await import('../si/ai-guide');
    const md = await loadAiGuide();
    let copied = true;
    await navigator.clipboard.writeText(guideToCopy(md)).catch(() => { copied = false; });
    let note = '';
    if (!p.readOnly) {
      try {
        const did = await writeAiNotes(p, md);
        note = did === 'kept' ? ' The project’s own AGENTS.md was left as it is.'
          : did === 'updated' ? ' The project’s note for AI assistants (AGENTS.md) was brought up to date (Edit ▸ Undo puts the old one back).'
          : ' The project has a note for AI assistants (AGENTS.md).';
      } catch (e) {
        note = ` The note for AI assistants (AGENTS.md) could not be added: ${e instanceof Error ? e.message : String(e)}.`;
      }
    }
    this.host.flash(copied
      ? `Copied the guide for AI assistants: paste it into your AI’s chat, then fill in where your files are.${note} Close the project before your AI works on it.`
      : `Could not use the clipboard: Help ▸ Save Guide for AI Assistants… saves the guide as a file instead.${note}`, 9000);
  }

  private async importSi(): Promise<void> {
    if (this.importing) { this.host.flash('An SI is being imported already. Wait for it to finish, then import the next one.'); return; }
    this.importing = true;
    try { if (await importNotice()) await this.importSiNow(); } finally { this.importing = false; }
  }

  private async importSiNow(): Promise<void> {
    const [f] = await this.host.pickFiles('Supporting Information (Word or PDF)', ['docx', 'doc', 'pdf']);
    if (!f) return;
    await this.commitAll();
    const [{ readSiFile, paraText }, I, { askImport, importSummary, importProgress }, { applyPlan }, { emfToSvg }] = await Promise.all([
      import('../si/si-import-read'), import('../si/si-import'), import('./si-import-dialog'), import('../si/si-import-apply'), import('../render/emf-read'),
    ]);
    // A window of its own from here to the end: the project can't be changed while the SI is read
    // and written (a change would become part of the import's Undo step), and reading can be cancelled.
    const busy = importProgress(`Import SI: ${f.name}`);
    let pdf: import('../si/si-import-pdf').PdfPages | null = null;
    try {
      busy.say(`Reading “${f.name}”…`);
      let read;
      try {
        read = await readSiFile(f.name, f.bytes, (done, total) => { busy.say(`Reading “${f.name}”: ${done} of ${total}`); return !busy.cancelled; });
      } catch (e) {
        busy.close();
        this.host.flash(`“${f.name}” could not be read: ${e instanceof Error ? e.message : String(e)}`, 8000);
        return;
      }
      if (busy.cancelled || read.stopped) return;
      if (read.error) { busy.hide(); await ask('Import SI', [], { noCancel: true, ok: 'Close', note: read.error }); return; }
      busy.say('Finding the compounds…');
      await new Promise((r) => setTimeout(r, 0));
      const plan = I.analyse(read.paras);
      if (plan.objects?.length) {
        // Word: structures from the SI's ChemDraw drawings (by their labels, or a compound's own
        // drawing), then its Mnova spectra, each matched to its compound
        const [{ assignStructures }, { wordSpectra }, { loadCdxmlReader, cdxmlMolfile }] = await Promise.all([import('../si/si-import-structures'), import('../si/si-import-spectra'), import('../si/ms-read')]);
        await loadCdxmlReader();
        const tools = { facts: (ms: string[]) => this.host.siFacts(ms).catch(() => ms.map(() => null)), molfileOf: cdxmlMolfile };
        busy.say('Reading the structures and spectra…');
        await new Promise((r) => setTimeout(r, 0));
        try { await assignStructures(plan, tools); } catch { /* the structures can still be drawn by hand */ }
        if (busy.cancelled) return;
        try { plan.spectra = await wordSpectra(plan, tools); } catch { /* the spectra can still be added by hand */ }
      } else if (read.kind === 'pdf' && read.data) {
        // PDF: each compound's drawing, the sections' figures and tables, and the spectrum pages cut out as pictures
        const [{ PdfPages, addPictures, addFigures }, { pdfSpectra }] = await Promise.all([import('../si/si-import-pdf'), import('../si/si-import-spectra')]);
        pdf = await PdfPages.open(read.data);
        if (pdf) {
          try {
            await addPictures(pdf, plan, (d, t) => { busy.say(`Cutting out the structures: ${d} of ${t}`); return !busy.cancelled; });
            busy.say('Cutting out the figures and tables…');
            await addFigures(pdf, plan, () => !busy.cancelled);
            plan.spectra = await pdfSpectra(pdf, plan, read.spectrum_pages, (d, t) => { busy.say(`Cutting out the spectra: page ${d} of ${t}`); return !busy.cancelled; });
          } catch { /* what was cut out stands; the rest can be added by hand */ }
        }
      }
      // the HRMS lines with no adduct printed: settled by the structure, else the name's, else asked about after the import
      const doubtful = plan.compounds.filter((c) => c.adduct_doubt);
      if (doubtful.length) busy.say('Checking the HRMS adducts…');
      for (const c of doubtful) {
        if (busy.cancelled) return;
        const drawn = c.structure ? (await this.host.siFacts([c.structure]).catch(() => null))?.[0] ?? null : null;
        const named = c.name ? await Promise.resolve(this.host.nameFacts?.(c.name)).then((f) => f ?? null, () => null) : null;
        settleAdduct(c, drawn, { file: read.file_name, named });
        // (the picture only when one line there has both masses: two compounds can share the calculated one)
        const d = c.adduct_doubt, found = partText((c.values.hrms as Json | undefined)?.found);
        const lines = d && pdf && isUndecided(c.values.hrms, 'adduct') ? read.paras.filter((x) => x.page > 0 && x.page >= c.page - 1 && x.page <= c.page + 3 && [d.mark, found].every((t) => paraText(x).includes(t))) : [], at = lines.length === 1 ? lines[0] : undefined;
        if (d && at) d.picture = (await pdf!.cut(at.page, [at.left - 4, at.top - 3, at.right + 4, at.bottom + 3]).catch(() => null))?.data;
      }
      if (busy.cancelled) return;
      busy.hide();
      if (!plan.compounds.length && !plan.gps.length && !plan.sections.length) {
        await ask('Import SI', [], { noCancel: true, ok: 'Close', note: `No compounds, general procedures or sections were recognized in “${f.name}”. Compounds are found by a heading with the name and ID, such as “1-Phenylethanol (2a).”, followed by its data.`, points: read.notes });
        return;
      }
      const p = this.project;
      const thePdf = pdf;
      const choice = await askImport(plan, read, {
        pictureOf: (m) => this.host.pictureOf(m),
        analyze: (m) => this.host.analyze(m),
        dataSections: p && !p.readOnly ? p.dataSections.map((s) => ({ id: s.id, name: s.name })) : null,
        canMakeProject: !!this.host.newSiProject,
        afterOutline: thePdf ? async (pl) => { await import('../si/si-import-pdf').then((m) => m.addFigures(thePdf, pl)); } : undefined,
      });
      pdf?.close();
      pdf = null;
      if (!choice) return;
      const target = choice.newProject ? await this.host.newSiProject?.() ?? null : p;
      if (!target) return;
      if (target.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
      // (a drawing's or a Mnova spectrum's EMF as an SVG, its EMF kept beside it to convert again)
      const fromEmf = async (emf: Uint8Array): Promise<[Uint8Array, string, Uint8Array | null, string] | null> => {
        const svg = emfToSvg(emf);
        return svg ? [new TextEncoder().encode(svg.svg), '.svg', emf, '.emf'] : null;
      };
      await this.commitAll();
      journalOf(target.folder)?.settle();
      busy.canCancel(false);        // (from here it is one Undo step: Edit ▸ Undo takes it back)
      busy.say('Writing the compounds and sections…');
      busy.show();
      let result;
      try {
        result = await applyPlan(target, plan, read.file_name, {
          mode: choice.mode, sectionId: choice.sectionId,
          pictureFor: fromEmf, figureFor: fromEmf, spectrumFor: fromEmf,
          factsOf: async (m) => (await this.host.siFacts([m]))[0] ?? null,
          progress: (_d, _t, text) => busy.say(text),
        });
      } catch (e) {
        busy.close();
        this.host.flash(`The import stopped: ${e instanceof Error ? e.message : String(e)}. What was written so far is one step of Edit ▸ Undo.`, 10000);
        return;
      } finally {
        this.forgetStructure();
        this.labelsRead = false;
        this.shownKey = '';
        this.refresh();
        this.host.changed();
      }
      busy.close();
      const k = this.kept(target);
      for (const x of result.undecided) if (x.picture) {
        const url = URL.createObjectURL(new Blob([x.picture as BlobPart], { type: 'image/png' }));
        k.lines.set(`${x.compound}/${x.field}/${x.part}`, url);
      }
      const n = result.undecided.length, unsure = n ? [`${n} ${n === 1 ? 'value isn’t' : 'values aren’t'} certain and ${n === 1 ? 'was' : 'were'} left blank: accept, reject or edit ${n === 1 ? 'it' : 'them'} in Review Suggestions.`] : [];
      const note = `Imported “${read.file_name}”. Edit ▸ Undo takes the whole import back.`, points = [...unsure, ...importSummary(result, plan)];
      await ask('Import SI', [], { noCancel: true, ok: 'Close', note, points });
      if (n) this.host.flash(`${n} ${n === 1 ? 'value needs' : 'values need'} review.`, 15000, { label: 'Review', run: () => { if (this.project === target) this.reviewSuggestions(); } });
    } finally {
      pdf?.close();
      busy.close();
    }
  }

  /** Commands that change nothing themselves (Trash… makes a step of each thing done in it). */
  private static NO_STEP = new Set(['import-si', 'trash', 'reload', 'save-no-history', 'snapshot', 'project-settings', 'warnings', 'review-warnings', 'review-suggestions', 'compile-doc', 'compile-pdf', 'spelling', 'live-preview', 'save-snapshot-docx',
    'paste', 'cut', 'copy', 'find', 'replace', 'go-to', 'select-all', 'cover-page', 'toc', 'manage-references', 'bibliography', 'page-setup', 'header', 'footer', 'page-number',
    'heading-numbers', 'styles', 'caption-labels', 'structure-layout', 'dictionary', 'manuscript-check', 'view-multiple', 'show-marks', 'nav-pane', 'page-collapse', 'view-ruler',
    'new-comment', 'comment-prev', 'comment-next', 'show-comments', 'show-resolved',
    // (each decision is a step of its own: si-review.ts)
    'review-pane', 'review-accept', 'review-reject', 'review-accept-all', 'review-reject-all', 'review-prev', 'review-next']);

  /** A ribbon command, as one step of Undo (named as on its button). */
  async run(cmd: string): Promise<void> {
    commandRun(cmd);
    const p = this.project;
    if (!p) return;
    // (a new page to fill in: the SI page shown again if it was hidden)
    if (this.pageCollapsed && ['new-compound', 'new-scheme', 'new-section'].includes(cmd)) this.setPageCollapsed(false);
    try {
      const j = !SiMode.NO_STEP.has(cmd) ? journalOf(p.folder) : null;
      if (!j) { await this.command(cmd); return; }
      // (what was typed is saved as its own step first, so Undo takes the command back alone)
      await this.commitAll();
      if (this.project !== p) return;
      j.settle();
      await j.step(this.commandName(cmd), () => this.command(cmd));
    } catch (e) {
      this.host.flash(e instanceof SiProjectError ? e.message : `${this.commandName(cmd)} did not finish: ${e instanceof Error ? e.message : String(e)}`, 8000);
      if (this.project === p) { this.shownKey = ''; try { this.refresh(); } catch { /* (said already) */ } }
    }
  }

  /** What Undo calls a command: its button's name ("Undo Duplicate"). */
  private commandName(cmd: string): string {
    const b = this.ribbon?.querySelector<HTMLElement>(`[data-si="${cmd}"]`);
    const text = b ? trimEndWhere([...b.childNodes].filter((n) => !(n instanceof HTMLElement && n.classList.contains('rb-icon'))).map((n) => n.textContent ?? '').join(''), (c) => c === '…' || /\s/.test(c)).trim() : '';
    return text || ({ delete: 'Delete', rename: 'Rename', 'move-up': 'Move Up', 'move-down': 'Move Down', 'new-compound': 'New Compound', 'manual-id': 'Manual ID', 'ref-edit': 'Edit Reference' } as Record<string, string>)[cmd] || 'Change';
  }

  /** The name of the step Undo (or Redo) would take back: null with none. */
  history(redo: boolean): string | null {
    const j = this.project && !this.project.readOnly ? journalOf(this.project.folder) : null;
    return j ? j.history(redo) : null;
  }

  /** Edit ▸ Undo (Ctrl+Z) and Redo: the project's files as they were before (or after) the step; a typed change not yet saved is saved first. */
  undo(redo = false): Promise<void> {
    // (one at a time: Ctrl+Z held down never starts an Undo while another is putting files back)
    // (nothing is typed on the page until it is drawn again: its fields are of the project as it was before)
    // (the keys leave the box they are in: the page drawn again puts back what a box with the keys held, which is what Undo takes back)
    const at = document.activeElement;
    if (at instanceof HTMLElement && this.page.contains(at)) at.blur();
    this.undos++;
    const spacing = this.ribbon.querySelector<HTMLElement>('[data-si-cover-spacing]');
    this.page.inert = true;
    if (spacing) spacing.inert = true;
    const run = this.undoing.then(() => this.undoNow(redo)).finally(() => { if (--this.undos === 0) { this.page.inert = false; if (spacing) spacing.inert = false; } });
    this.undoing = run.then(() => {}, () => {});
    return run;
  }
  private undoing: Promise<void> = Promise.resolve();
  private undos = 0;

  private async undoNow(redo: boolean): Promise<void> {
    const p = this.project;
    const j = p ? journalOf(p.folder) : null;
    if (!p || !j) return;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    await this.preview?.flush();
    await this.commitAll();
    if (this.project !== p) return;
    if (j.isAct(redo)) {
      let did: string | null = null;
      try { did = await j.actAgain(redo); } catch (e) { this.host.flash(e instanceof Error ? e.message : String(e), 9000); }
      this.host.changed();
      if (this.project === p) this.refresh();
      if (did !== null) this.host.flash(`${redo ? 'Redid' : 'Undid'} ${did}.`, 2500);
      return;
    }
    let label: string | null = null;
    try {
      // (in the project's queue, with the folder read again: no change runs between the files put back and the page drawn from them;
      // the lock is checked once, before: a check that failed half-way would leave the step half put back)
      label = await this.queued(p, async () => {
        const hrmsOf = (): Map<string, string> => new Map(p.compounds.map((c) => [c.id, JSON.stringify(valuesOf(c).hrms ?? null)]));
        const before = hrmsOf();
        const got = await p.whileSure(() => (redo ? j.redo() : j.undo()));
        if (got !== null) {
          // (files put back but not read again: what is in memory is not saved over them, as after a Live Link change, readBack)
          try { await p.reload(); } catch (e) { p.stopSaving(`${redo ? 'Redo' : 'Undo'} put files back, but Chemweave could not read the project again from them (${e instanceof Error ? e.message : String(e)}), so what it shows may not be what is saved. So that it isn't saved over them, it is read-only here now. To keep a copy, use File ▸ Save As; to go on editing, close it and open it again.`); }
          // (a found m/z the step put back isn't filled again from the reports at once: Ctrl+Z goes on past a fill to the change that caused it)
          const k = this.kept(p);
          k.undone.clear();
          for (const [id, v] of hrmsOf()) if (before.get(id) !== v) k.undone.set(id, j.written);
        }
        return got;
      });
    } catch (e) {
      this.host.flash(e instanceof Error ? e.message : String(e), 9000);
      return;
    }
    if (label === null) { this.host.flash(redo ? 'Nothing to redo.' : 'Nothing to undo.'); return; }
    this.forgetStructure(undefined, p);
    if (this.project !== p) return;
    this.shownKey = '';
    this.refresh();
    void this.loadDictionary(true);
    this.host.changed();
    this.host.flash(`${redo ? 'Redid' : 'Undid'} ${label}.`, 2500);
    // (keys go on to the tree, for the next Ctrl+Z)
    if (!this.pane.contains(document.activeElement)) (this.tree.querySelector<HTMLElement>('.si-row.on') ?? this.tree).focus({ preventScroll: true });
  }

  /** Commands that change nothing in the project, so they work when it is open read-only (looking, finding, copying, compiling). */
  private static READ_ONLY_OK = new Set(['reload', 'save-no-history', 'project-settings', 'warnings', 'review-warnings', 'review-suggestions', 'compile-doc', 'compile-pdf', 'trash', 'comment-prev', 'comment-next', 'show-comments', 'show-resolved', 'review-pane', 'review-prev', 'review-next',
    'live-preview', 'find', 'go-to', 'copy', 'select-all', 'nav-pane', 'view-ruler', 'show-marks', 'view-multiple', 'page-collapse',
    // (only take the person to a page or to the project's settings, which show read-only)
    'cover-page', 'toc', 'manage-references', 'bibliography', 'manuscript-check', 'page-setup', 'header', 'footer', 'page-number', 'heading-numbers', 'styles', 'caption-labels', 'structure-layout', 'dictionary']);

  private async command(cmd: string): Promise<void> {
    const p = this.project;
    if (!p) return;
    if (p.readOnly && !SiMode.READ_ONLY_OK.has(cmd)) { this.host.flash('This SI project is open read-only.'); return; }
    await this.commitAll();
    if (this.project !== p) return;
    const s = this.currentSection();
    const c = this.currentCompound();
    const data = s?.type === 'data' ? s : null;
    const needData = (): SiSection | null => {
      if (data) return data;
      const only = p.dataSections;
      if (only.length === 1) return only[0];
      this.host.flash(only.length ? 'Select a Data section (or a compound in one) first.' : 'Make a Data section first: New Section ▸ Data section.');
      return null;
    };
    switch (cmd) {
      case 'new-table': {
        let sec = s;
        while (sec && sec.type !== 'text' && sec.parentId) sec = p.section(sec.parentId);
        if (sec?.type !== 'text') { this.host.flash('Select a Custom section (one with text) for the table.'); return; }
        await this.newTable(sec);
        return;
      }
      case 'new-figure':
      case 'new-figure-draw':
      case 'new-figure-paste':
      case 'new-figure-compound':
      case 'new-figure-name': {
        let sec = s;
        while (sec && sec.type !== 'text' && sec.parentId) sec = p.section(sec.parentId);
        if (sec?.type !== 'text') { this.host.flash('Select a Custom section (one with text) for the figure.'); return; }
        await this.newFigure(sec, cmd === 'new-figure' ? 'picture' : (cmd.slice(11) as 'draw' | 'paste' | 'compound' | 'name'));
        return;
      }
      case 'new-gp': {
        const d = needData();
        if (!d) return;
        await this.act(async () => { await p.addGeneralProcedure(d.id); this.pick = { kind: 'section', id: d.id }; this.pageTab.set(d.id, 'gps'); });
        return;
      }
      case 'add-author':
      case 'add-affiliation':
        if (this.pick.kind !== 'project' || !this.front) { this.pick = { kind: 'project' }; this.shownKey = ''; this.refresh(); }
        this.front?.add(cmd === 'add-author' ? 'author' : 'affiliation');
        return;
      case 'symbol':
        this.host.openSymbols();
        return;
      case 'new-scheme': {
        const d = needData();
        if (!d) return;
        const at = c && c.sectionId === d.id && !c.schemeId ? d.items.indexOf(c) + 1 : undefined;
        await this.act(async () => { const made = await p.addScheme(d.id, at); this.pick = { kind: 'scheme', id: made.id }; });
        return;
      }
      case 'new-compound': {
        const d = needData();
        if (!d) return;
        const at = c && c.sectionId === d.id && !c.schemeId ? d.items.indexOf(c) + 1 : undefined;
        await this.act(async () => { const made = await p.addCompound(d.id, at); this.pick = { kind: 'compound', id: made.id }; });
        return;
      }
      case 'new-section': {
        // inside the Custom section picked (a sub-section), or after the selected section
        let top = s;
        while (top?.parentId) top = p.section(top.parentId);
        const canNest = !!s && s.type === 'text' && p.depth(s) < MAX_SECTION_DEPTH;
        const fields: Parameters<typeof ask>[1] = [
          { name: 'type', label: 'Kind', value: 'data', options: [{ value: 'data', label: 'Data section (compounds)' }, { value: 'text', label: 'Custom section (text)' }, { value: 'file', label: 'Attachment section (a PDF or picture)' }, { value: 'xray', label: 'X-ray structure (a crystal structure from its CIF)' }] },
          { name: 'name', label: 'Name', value: '', placeholder: 'e.g. Synthesis and Characterization' },
        ];
        if (canNest) fields.push({ name: 'where', label: 'Where', value: 'after', options: [{ value: 'after', label: `After “${top!.name}”` }, { value: 'inside', label: `Inside “${s!.name}” (a sub-section)` }] });
        const got = await ask('New Section', fields, { ok: 'Make Section' });
        if (!got || !got.name.trim()) return;
        const inside = canNest && got.where === 'inside';
        const at = inside || !top || !p.top.includes(top) ? undefined : p.top.indexOf(top) + 1;
        await this.act(async () => {
          const made = await p.addSection(got.type as 'data' | 'text' | 'file' | 'xray', got.name.trim(), at, inside ? s!.id : null);
          // (an X-ray structure made with a compound picked shows that compound)
          if (made.type === 'xray' && c) await p.changeSection(made, ['compound'], () => { made.data.compound = c.id; });
          this.pick = { kind: 'section', id: made.id };
        });
        return;
      }
      case 'delete': await this.deletePicked(); return;
      case 'rename': await this.renamePicked(); return;
      case 'move-to': await this.moveTo(); return;
      case 'into-scheme': await this.moveTo(true); return;
      case 'out-of-scheme': {
        if (!c?.schemeId) { this.host.flash('Select a compound of a scheme page.'); return; }
        await this.act(() => this.moveOutOfScheme(c.id));
        return;
      }
      case 'to-scheme': await this.toScheme(); return;
      case 'duplicate': await this.duplicate(); return;
      case 'snapshot': {
        const why = this.host.noSnapshotWhy?.(p);
        if (why) { this.host.flash(why, 8000); return; }
        const got = await ask('Save Snapshot', [{ name: 'label', label: 'Name', value: '', placeholder: 'e.g. submitted' }], { ok: 'Save Snapshot', note: 'The whole project is zipped into its snapshots folder, named with today’s date and time and this name. Snapshots, the Word snapshot and build files are omitted.' });
        if (!got) return;
        this.host.flash('Saving the snapshot…', 1500);
        await this.act(async () => { const path = await saveSnapshot(p, got.label); this.host.flash(`Saved the snapshot ${path}.`, 5000); }, false);
        return;
      }
      case 'trash':
        await openTrash(p, (message) => { this.forgetStructure(); this.shownKey = ''; this.refresh(); this.host.changed(); this.host.flash(message, 3000); });
        return;
      case 'move-up':
      case 'move-down': {
        const step = cmd === 'move-up' ? -1 : 1;
        if (c) {
          const [sid, kid, i] = p.position(c);
          const size = kid ? p.scheme(kid).children.length : p.section(sid).items.length;
          const j = i + step;
          if (j < 0 || j >= size) return;
          await this.act(() => p.moveCompound(c.id, sid, step > 0 ? j + 1 : j, kid));
          if (kid && p.position(c)[2] === i) this.host.flash('A scheme page’s compounds follow the order of their boxes: move the box in the scheme instead.', 4000);
        } else if (this.pick.kind === 'scheme') {
          // (the scheme page itself, among the items of its section: not the section that holds it)
          const k = p.scheme(this.pick.id);
          const sec = p.section(k.sectionId);
          const i = sec.items.indexOf(k), j = i + step;
          if (i < 0 || j < 0 || j >= sec.items.length) return;
          await this.act(() => p.moveScheme(k.id, sec.id, step > 0 ? j + 1 : j));
        } else if (s && this.pick.kind === 'section') {
          const list = s.parentId ? p.section(s.parentId).children : p.top;
          const i = list.indexOf(s), j = i + step;
          if (i < 0) {
            const under = [...p.anchored.values()].find((l) => l.includes(s)) ?? [];
            if (under.length < 2) { this.host.flash('This X-ray structure is printed under its compound, the only one there. Project ▸ Move To, or Crystal Structure ▸ Under the Compound, makes it a section of its own.', 5000); return; }
            const to = under.indexOf(s) + step;
            if (to >= 0 && to < under.length) await this.act(() => p.moveXrayUnder(s.id, step));
            return;
          }
          if (j < 0 || j >= list.length) return;
          await this.act(() => p.moveSection(s.id, step > 0 ? j + 1 : j, s.parentId));
        } else this.host.flash('Select a compound, a scheme page or a section to move; a compound’s spectra page moves with its compound.', 5000);
        return;
      }
      case 'id-table': {
        const d = needData();
        if (d) { this.pageTab.set(d.id, 'ids'); this.shownKey = ''; this.go({ kind: 'section', id: d.id }); }
        return;
      }
      case 'fill-pattern': {
        const d = needData();
        if (!d) return;
        const got = await askPatternIds(compoundsOf(d).length);
        if (!got) return;
        if ('problem' in got) { this.host.flash(got.problem); return; }
        await this.act(() => p.setIdTable(d.id, got.ids));
        return;
      }
      case 'pages-for-ids': {
        const d = needData();
        if (!d) return;
        const ids = p.idsWithoutPages(d);
        if (!ids.length) { this.host.flash('Every ID in the table has a compound page already.'); return; }
        let done = false;
        await this.act(async () => { for (const _ of ids) await p.addCompound(d.id); done = true; });
        // (when it could not be saved the reason is on the screen: it is not replaced by a success)
        if (done) this.host.flash(`Added ${ids.length} compound page${ids.length === 1 ? '' : 's'}: ${ids.join(', ')}.`);
        return;
      }
      case 'manual-id': {
        if (!c) { this.host.flash('Select a compound first.'); return; }
        const got = await ask('Compound ID', [{ name: 'id', label: 'Manual ID', value: idOverride(c), placeholder: 'empty: the ID from the section’s table' }], { ok: 'Set ID', note: 'A Manual ID replaces the compound’s ID, but it still uses up its row of the ID table, so the compounds after it keep theirs.' });
        if (got) await this.act(() => p.setIdOverride(c, got.id));
        return;
      }
      case 'edit-structure':
        if (!c) { this.host.flash('Select a compound first.'); return; }
        this.editStructure(c);
        return;
      case 'from-library': await this.fromLibrary(needData()); return;
      case 'to-library': {
        const list = c ? [c] : data ? compoundsOf(data) : p.compounds;
        await this.toLibrary(list);
        return;
      }
      case 'cite-library': await this.citeFromLibrary(this.pick.kind === 'references' ? null : c); return;
      case 'ref-doi': case 'ref-new': case 'ref-import': case 'ref-edit': case 'ref-delete': await this.references(cmd); return;
      case 'name-pubchem': await this.nameFromPubChem(c); return;
      case 'structure-to-name': await this.structureToName(c ? [c] : data ? compoundsOf(data).filter((x) => !compoundName(x) && !offPage(x).has('name')) : []); return;
      case 'add-field': {
        // the selected compound gets the field; a Data section picked gets it on its list of fields
        if (!c && data && this.pick.kind === 'section') {
          const entries = defaultFieldsOf(data);
          const got = await this.chooseField(entries.map((e) => e.key), entries.map((e) => e.custom?.label ?? ''));
          if (got) {
            await this.act(() => p.setDefaultFields(data.id, [...entries, { ...got, required: false }]));
            // (not when it could not be saved: the reason is on the screen)
            if (defaultFieldsOf(data).some((e) => e.key === got.key)) this.host.flash('Added to the section’s Default Fields (its tab on the section’s page).');
          }
          return;
        }
        if (!c) { this.host.flash('Select a compound, or a Data section to change its list of fields.'); return; }
        const got = await this.chooseField(fieldKeys(c), (Array.isArray(c.data.fields) ? (c.data.fields as FieldEntry[]) : []).map((e) => (e && typeof e === 'object' ? e.custom?.label ?? '' : '')), removedFieldsOf(c).filter((e) => e.custom && !fieldKeys(c).includes(e.key)));
        if (got) await this.act(() => p.addField(c, got));
        return;
      }
      case 'remove-field': {
        if (!c) { this.host.flash('Select a compound first.'); return; }
        if (p.readOnly) { this.host.flash('This project is open read-only.'); return; }
        const can = fieldsOf(c).map((e) => fieldDef(e)).filter((d): d is FieldDef => !!d && d.removable !== false && d.kind !== 'structure');
        if (!can.length) { this.host.flash('This compound has no fields to remove.'); return; }
        const last = this.lastField?.compound === c.id ? this.lastField.key : '';
        const first = can.find((d) => d.key === last) ?? can[0];
        const got = await ask('Remove Field', [{ name: 'key', label: 'Field', value: first.key, options: can.map((d) => ({ value: d.key, label: d.label })) }], { ok: 'Remove', note: 'For this compound only. What was typed in it is kept, to add back from the Removed line under its fields.' });
        const def = got && can.find((d) => d.key === got.key);
        if (def) await this.removeField(c, def);
        return;
      }
      case 'add-stored': {
        if (!c) { this.host.flash('Select a compound first.'); return; }
        if (p.readOnly) { this.host.flash('This project is open read-only.'); return; }
        const files = await this.host.pickFiles('Files to store', []);
        if (files.length) await this.addStored(c, files);
        return;
      }
      case 'add-spectra':
      case 'add-files': {
        if (!c) { this.host.flash('Select a compound first.'); return; }
        // (the field is added with the files, as one step, once they are chosen: a cancelled window leaves nothing added)
        await this.addFiles(c, ALL_FIELDS.get(cmd === 'add-spectra' ? 'spectra' : 'files')!);
        return;
      }
      case 'add-hrms-report': {
        if (!c) { this.host.flash('Select a compound first.'); return; }
        const files = await this.host.pickFiles('HRMS reports', REPORT_EXTS);
        if (files.length) await this.addReports(c, files);
        return;
      }
      case 'live-preview':
        this.toggleLive();
        return;
      case 'new-comment': await this.newComment(); return;
      case 'comment-prev': case 'comment-next': {
        const pv = this.preview;
        const list = pv && this.liveOn && pv.holds(this.project) ? pv.comments.placed() : [];
        if (!pv || !list.length) { this.host.flash(this.liveOn ? 'No flags or comments in the Live Preview.' : 'Turn on View ▸ Live Preview to go through the flags and comments.'); return; }
        const at = list.findIndex((x) => x.id === pv.comments.active);
        const next = cmd === 'comment-next' ? (at + 1) % list.length : (at <= 0 ? list.length : at) - 1;
        pv.comments.shown = true;
        pv.comments.goTo(list[next].id);
        this.commentState();
        return;
      }
      case 'show-comments': {
        const pv = this.preview;
        if (!pv) return;
        pv.comments.shown = !pv.comments.shown;
        pv.comments.update();
        pv.view.redraw();
        this.commentState();
        return;
      }
      case 'review-pane': case 'review-accept': case 'review-reject': case 'review-accept-all': case 'review-reject-all': case 'review-prev': case 'review-next':
        await this.review?.command(cmd);
        return;
      case 'show-resolved':
        SiMode.showResolved = !SiMode.showResolved;
        this.commentState();
        this.liveSoon(0);
        return;
      case 'paste-spectrum':
        if (!c) { this.host.flash('Select a compound first.'); return; }
        await this.pasteSpectrum(c);
        return;
      case 'paste-structure':
        if (!c) { this.host.flash('Select a compound first.'); return; }
        await this.pasteStructure(c);
        return;
      case 'structure-from-name':
        if (!c) { this.host.flash('Select a compound first.'); return; }
        await this.structureFromName(c);
        return;
      case 'add-nmr-report': {
        if (!c) { this.host.flash('Select a compound first.'); return; }
        // (the field is added and the report put with the reports it starts with, as one step: adding the field makes the usual ones)
        await this.act(async () => {
          if (!fieldKeys(c).includes('nmr')) await p.addField(c, { key: 'nmr' });
          const reports = (Array.isArray(valuesOf(c).nmr) ? valuesOf(c).nmr : []) as Json[];
          const used = new Set(reports.map((r) => partText(r.nucleus)));
          const nucleus = (['1H', '13C', '19F', '31P'] as const).find((n) => !used.has(n)) ?? '1H';
          await p.setValue(c, 'nmr', [...reports, { id: newId('r'), nucleus, label: '', text: '' }]);
        });
        return;
      }
      case 'apply-fields': {
        const d = needData();
        if (!d) return;
        let n = 0, done = false;
        await this.act(async () => { n = await p.applyDefaultFields(d.id); done = true; });
        if (done) this.host.flash(n ? `Updated the fields of ${n} compound page${n === 1 ? '' : 's'}.` : 'Every compound page has the section’s fields already.');
        return;
      }
      case 'warnings':
        this.go({ kind: 'warnings' });
        return;
      case 'review-suggestions':
        this.reviewSuggestions();
        return;
      case 'review-warnings':
        this.host.warnings?.()?.review();
        return;
      case 'spelling':
        // (the words are gone to on the SI page: shown again if it was hidden)
        if (this.pageCollapsed) this.setPageCollapsed(false);
        const page = JSON.stringify(this.pick);
        if (typingPrefs.spelling) await spellerReady();
        // (nor on another page, gone to while the words were loading)
        if (this.project !== p || JSON.stringify(this.pick) !== page || nextMisspelled(this.page)) return;
        this.host.flash(!typingPrefs.spelling ? 'The spelling check is off (Edit ▸ Typing and Spelling).' : siSpellingProblem() || 'No misspelled words on this page.', siSpellingProblem() ? 8000 : undefined);
        return;
      case 'save-snapshot-docx':
        if (this.host.saveSnapshotDocx) await this.host.saveSnapshotDocx(p);
        return;
      case 'compile-doc':
      case 'compile-pdf':
        await this.compile(cmd === 'compile-pdf');
        return;
      case 'import-si': await this.importSi(); return;
      case 'ai-import': await this.aiImport(p); return;
      case 'reload':
        // a project file: opened again from the file (its unsaved changes dropped, once the person agrees)
        if ((p.file !== null || p.fileName !== null) && this.host.reloadFile) { this.forgetStructure(); await this.host.reloadFile(p); return; }
        this.forgetStructure();
        {
          let read = false;
          await this.act(async () => { await p.reload(); read = true; });
          this.host.changed();
          // (not when it could not be read: the reason is on the screen)
          if (read) this.host.flash('Read the project folder again.');
        }
        return;
      case 'save-no-history': await this.host.saveWithoutHistory?.(p); return;
      case 'project-settings':
        this.projectSettings();
        return;
      // ---- the commands Document mode's ribbon has (Clipboard, Editing, Layout, References, Review, View)
      case 'paste': case 'cut': case 'copy': case 'select-all': await this.clipboardCommand(cmd); return;
      case 'find': case 'replace': {
        const pv = await this.previewShown();
        if (!pv) { this.host.flash(this.noPreviewWhy(cmd === 'find' ? 'Find looks in the Live Preview' : 'Replace works in the Live Preview')); return; }
        pv.showFind(cmd === 'replace');
        return;
      }
      case 'go-to': await this.goTo(); return;
      case 'cover-page': this.go({ kind: 'project' }); return;
      case 'toc':
        this.go({ kind: 'project' });
        // (after the page is drawn)
        requestAnimationFrame(() => this.page.querySelector<HTMLElement>('[data-si-toc]')?.scrollIntoView({ block: 'start' }));
        return;
      case 'manage-references': case 'bibliography': this.go({ kind: 'references' }); return;
      case 'insert-citation': await this.citeFromLibrary(c); return;
      case 'page-setup': case 'header': case 'footer': case 'page-number': this.projectSettings('page'); return;
      case 'heading-numbers': this.projectSettings('headings'); return;
      case 'styles': this.projectSettings('styles'); return;
      case 'caption-labels': this.projectSettings('labels'); return;
      case 'structure-layout': this.projectSettings('layout'); return;
      case 'dictionary': this.projectSettings('dictionary'); return;
      case 'manuscript-check': this.go({ kind: 'manuscript' }); return;
      case 'show-marks': case 'view-multiple': {
        const pv = this.liveOn ? await this.livePreview() : null;
        if (!pv) { this.host.flash('This changes the Live Preview: turn it on first (View ▸ Live Preview).'); return; }
        if (cmd === 'show-marks') pv.showMarks = !pv.showMarks; else pv.multiplePages = !pv.multiplePages;
        this.viewState();
        return;
      }
      case 'view-ruler':
        if (!this.liveOn) { this.host.flash('The Ruler is over the Live Preview: turn it on first (View ▸ Live Preview).'); return; }
        await this.livePreview();
        this.setRuler(!siPreviewPrefs.ruler);
        return;
      case 'page-collapse':
        if (!this.liveOn) { this.host.flash('The SI page is hidden for the Live Preview: turn it on first (View ▸ Live Preview).'); return; }
        this.setPageCollapsed(!this.pageCollapsed);
        return;
      case 'nav-pane':
        this.pane.classList.toggle('si-tree-off');
        try { localStorage.setItem('si.navPane', this.pane.classList.contains('si-tree-off') ? 'off' : 'on'); } catch { /* (not kept) */ }
        this.edgesNow();
        requestAnimationFrame(() => this.live.view?.resize());
        this.viewState();
        return;
    }
  }

  /** The View tab's buttons pressed or not (Show/Hide ¶, Multiple Pages, Navigation Pane). */
  private viewState(): void {
    // (every button for the command: a copy in a group of your own too)
    const set = (cmd: string, on: boolean): void => { for (const b of this.ribbon.querySelectorAll(`[data-si="${cmd}"]`)) b.setAttribute('aria-pressed', String(on)); };
    set('show-marks', !!this.preview?.showMarks);
    set('view-multiple', !!this.preview?.multiplePages);
    set('nav-pane', !this.pane.classList.contains('si-tree-off'));
    set('page-collapse', this.pageCollapsed);
    const ru = this.ribbon.querySelector<HTMLInputElement>('input[data-si="view-ruler"]');
    if (ru) ru.checked = siPreviewPrefs.ruler;
    // (these change the Live Preview: not while it is off)
    for (const cmd of ['show-marks', 'view-multiple', 'view-ruler']) {
      for (const b of this.ribbon.querySelectorAll<HTMLButtonElement | HTMLInputElement>(`[data-si="${cmd}"]`)) b.disabled = !this.liveOn;
    }
  }

  /** Paste, Cut, Copy and Select All: where the person was typing, on the SI page or in the Live Preview. */
  private async clipboardCommand(cmd: string): Promise<void> {
    const field = this.plainTyped();
    if (field) {
      if (cmd === 'select-all') { field.select(); return; }
      // (before the clipboard is read, which some browsers ask about)
      if (cmd !== 'copy' && this.isLocked(field)) return;
      if (cmd !== 'paste') { if (!document.execCommand(cmd)) this.host.flash(`Press Ctrl+${cmd === 'cut' ? 'X' : 'C'} to ${cmd}: this window may not use the clipboard from a button.`); return; }
      const text = await this.clipboardText();
      if (text !== null && this.plain === field && this.plainTyped()) this.typeInPlain(field, text);
      return;
    }
    const pv = this.previewTyped;
    if (pv) {
      if (cmd === 'select-all') { pv.selectAll(); return; }
      if (cmd !== 'paste') { if (!pv.copyOut(cmd === 'cut')) this.host.flash(`Select some text in the Live Preview first, then ${cmd === 'cut' ? 'Cut' : 'Copy'}.`); return; }
      // (Keep Source Formatting, as Ctrl+V: bold, italics, underline, sub- and superscripts kept)
      const there = this.stillThere(), got = await this.clipboardRich();
      if (!there()) return;
      if (got?.html) await pv.pasteFormatted(got.html, got.plain);
      else if (got?.plain) pv.pasteText(got.plain);
      return;
    }
    if (!this.restoreTyping()) { this.host.flash('Click in a text box on the SI page, or in the Live Preview, first.'); return; }
    if (cmd === 'select-all') {
      // (a box that can't be typed in, a read-only project's: its own text, as the browser selects the whole page there)
      const box = this.typing;
      if (box?.contentEditable === 'false') { const r = document.createRange(); r.selectNodeContents(box); const sel = getSelection()!; sel.removeAllRanges(); sel.addRange(r); } else document.execCommand('selectAll');
      return;
    }
    // (a cut from a button reaches the box with no beforeinput to refuse it)
    if (cmd === 'cut' && this.typing && selectionHasTag(this.typing)) { this.host.flash(KEEP_TAGS); return; }
    if (cmd !== 'paste') { if (!document.execCommand(cmd)) this.host.flash(`Press Ctrl+${cmd === 'cut' ? 'X' : 'C'} to ${cmd}: this window may not use the clipboard from a button.`); return; }
    if (this.boxLocked()) return;
    // (as Ctrl+V: a box that keeps bold, italics, sub- and superscripts gets the copied formatting too)
    const there = this.stillThere(), got = await this.clipboardRich();
    if (!got || !there() || !this.restoreTyping()) return;
    const at = document.activeElement;
    if (got.html && at) {
      const dt = new DataTransfer();
      dt.setData('text/plain', got.plain);
      dt.setData('text/html', got.html);
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      at.dispatchEvent(ev);
      if (ev.defaultPrevented) return;
    }
    typeInto(this.typing!, got.plain, (m) => this.host.flash(m));
  }

  /** The copied text, with its HTML when there is some; null (said why) when the clipboard can't be read from a button. */
  private async clipboardRich(): Promise<{ plain: string; html: string } | null> {
    if (this.host.copyRefused?.()) { this.host.flash(NO_TEXT_IN_DRAWING); return null; }
    try {
      const items = await navigator.clipboard.read();
      let plain = '', html = '';
      for (const it of items) {
        if (!html && it.types.includes('text/html')) html = await (await it.getType('text/html')).text();
        if (!plain && it.types.includes('text/plain')) plain = await (await it.getType('text/plain')).text();
      }
      // (in the Windows app, a drawing copied here as an object for Word has its SMILES only as "SMILES")
      if (!plain && nativeClipboard) plain = await nativeText().catch(() => '');
      return { plain, html };
    } catch {
      const t = await this.clipboardText();
      return t === null ? null : { plain: t, html: '' };
    }
  }

  /** The copied text, or null (said why) when the clipboard can't be read from a button. */
  private async clipboardText(): Promise<string | null> {
    if (this.host.copyRefused?.()) { this.host.flash(NO_TEXT_IN_DRAWING); return null; }
    try {
      // (the Windows app's clipboard read itself, with the "SMILES" of a drawing copied here as an object for Word)
      return await readClipboardText();
    } catch {
      this.host.flash('Press Ctrl+V to paste: this window may not read the clipboard from a button.');
      return null;
    }
  }

  /** Home ▸ Go To: a page of the compiled SI (by its number) or a compound (by its ID). */
  private async goTo(): Promise<void> {
    const p = this.project!;
    const got = await ask('Go To', [{ name: 'where', label: 'Page number or compound ID', value: '', placeholder: 'e.g. S12, or 3a' }], { ok: 'Go To' });
    const w = got?.where.trim();
    if (!w) return;
    const c = p.compounds.find((x) => this.idOf(x).toLowerCase() === w.toLowerCase());
    const pv = await this.previewShown();
    const page = pv ? pv.pageIndexOf(w) : -1;
    if (c && page >= 0) {
      // (both: "3" is compound 3 and page 3)
      const which = await askChoice('Go To', `“${w}” is a compound’s ID and a page number.`, [{ value: 'compound', label: `Compound ${w}` }, { value: 'page', label: `Page ${w}`, primary: true }, { value: 'cancel', label: 'Cancel' }], 'cancel');
      if (which === 'page') pv!.goToPage(page);
      else if (which === 'compound') this.go({ kind: 'compound', id: c.id });
      return;
    }
    if (c) { this.go({ kind: 'compound', id: c.id }); return; }
    if (pv && page >= 0) { pv.goToPage(page); return; }
    if (!pv && isPageNumber(w, pageSettings(p.settings))) { this.host.flash(this.noPreviewWhy('Pages are counted in the Live Preview')); return; }
    this.host.flash(`No compound has the ID “${w}”${pv ? ', and no page is numbered that' : ''}.`);
  }

  /** Project ▸ Project Settings: the project's settings window (at a page: output, headings, page, labels, structures, schemes). */
  projectSettings(page?: string): void {
    const p = this.project;
    if (!p) return;
    import('./si-settings').then(({ siSettingsWindow }) => siSettingsWindow(p, {
      save: (change) => this.act(async () => {
        if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
        // (a save that fails leaves the settings as they were)
        const was = cloneJson(p.settings);
        try { await change(); await p.saveSettings(); } catch (e) { if (!(e instanceof ChangedOutsideError)) putBack(p.settings, was); throw e; }
        // (structures and schemes are drawn again in the style chosen)
        this.forgetStructure();
        this.host.changed();
      }),
      chooseDrawingStyle: (current, note) => this.host.chooseDrawingStyle(current, note),
      dictionaryChanged: () => void this.loadDictionary(true),
      say: (m) => this.host.flash(m, 8000),
    }, page), (e: unknown) => this.host.flash(`Could not open the settings: ${String(e)}`));
  }

  /** Pick one of the library's fields (or make one), leaving out those the page has. */
  /** `removed`: custom fields taken off this compound's page, offered to come back as they were. */
  private async chooseField(have: string[], haveLabels: string[] = [], removed: FieldEntry[] = []): Promise<FieldEntry | null> {
    const options = [...CORE_FIELDS, ...LIBRARY_FIELDS].filter((f) => !have.includes(f.key) && f.kind !== 'structure').map((f) => ({ value: f.key, label: f.label }));
    options.push(...removed.map((e) => ({ value: e.key, label: e.custom?.label || e.key })));
    options.push({ value: '+custom', label: 'A custom field…' });
    const got = await ask('Add Field', [{ name: 'key', label: 'Field', value: options[0]?.value ?? '+custom', options }], { ok: 'Add' });
    if (!got) return null;
    const own = removed.find((e) => e.key === got.key);
    if (own) return { key: own.key, custom: { ...own.custom } };
    if (got.key !== '+custom') return { key: got.key };
    // (a new custom field never takes the name or key of one taken off this page: that one comes back with its own value)
    return this.askCustomField([...have, ...removed.map((e) => e.key)], [...haveLabels, ...removed.map((e) => e.custom?.label ?? '')]);
  }

  /** A field of the person's own: its name and kind asked for; null when canceled or the name is taken. */
  private async askCustomField(have: string[], haveLabels: string[]): Promise<FieldEntry | null> {
    const own = await ask('Custom Field', [
      { name: 'label', label: 'Name', value: '', placeholder: 'e.g. Purity' },
      { name: 'type', label: 'Kind', value: 'short_text', options: [{ value: 'short_text', label: 'Short text' }, { value: 'long_text', label: 'Long text' }, { value: 'number_unit', label: 'Number with unit' }, { value: 'file', label: 'File(s)' }] },
    ], { ok: 'Add' });
    if (!own || !own.label.trim()) return null;
    const label = own.label.trim();
    // (a custom name is never one of the built-in fields' names either: two fields called Yield can't be told apart)
    if ([...haveLabels, ...[...ALL_FIELDS.values()].map((d) => d.label)].some((x) => x.trim().toLowerCase() === label.toLowerCase())) { this.host.flash('There is a field with that name already.'); return null; }
    // (the key is made from the letters and digits of the name; a name with none, or one that makes a key a field has already, gets a number after it)
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);
    const base = slug || 'field';
    let key = `custom_${base}`;
    for (let n = 2; ALL_FIELDS.has(key) || have.includes(key); n++) key = `custom_${base}_${n}`;
    return { key, custom: { label, type: own.type } };
  }

  /** Save a compound's structure drawn or pasted here over `was`, the one the person had before them (another program's by now: whose stays is asked, act), then say the `notes` on it. */
  private async putStructure(p: SiProject, c: SiCompound, mol: string, was: string | undefined, notes: string[], label?: string): Promise<void> {
    let isSaved = false, isLate = false;
    const say = (): void => { if (notes.length) this.host.flash(notes.join(' '), 8000); };
    await this.act(async () => {
      this.stillIn(p, c);
      await p.setStructure(c, mol, was);
      this.forgetStructure(c);
      this.shownMols.set(c, mol);
      isSaved = true;
      // (saved after the question whose stays: said by this run, as the first is over)
      if (isLate) setTimeout(say);
    }, true, undefined, undefined, label);
    isLate = true;
    if (isSaved) say();
  }

  private editStructure(c: SiCompound): void {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    const rev = p.revision;
    void p.readStructure(c).then((mol) => {
      const contents = mol ? this.host.contentsOf(mol) : null;
      this.draw(contents, `${this.idOf(c)} ${compoundName(c) || 'Structure'}`.trim(), (got) => {
        if (!got || !this.sameCompound(p, c, rev, 'structure')) return;
        if (!got.atoms.length) { this.host.flash('Nothing was drawn, so the structure was left unchanged.'); return; }
        const m = this.host.molfileOf(got);
        if (!m.molblock) { this.host.flash(m.problem ?? 'The drawing could not be read as a structure.'); return; }
        void this.putStructure(p, c, m.molblock, mol, m.notes ?? []);
      });
    });
  }

  /**
   * Whether a compound is still the one a change was started on (its project open and unchanged
   * since `rev`): a change waiting on the clipboard, a question or a window is refused, said, when
   * Undo or a change from outside read the project again meanwhile (it would go to a compound no
   * longer in the project, or over what the reload brought in).
   */
  private sameCompound(p: SiProject, c: SiCompound, rev: number, what: string): boolean {
    if (this.project === p && p.revision === rev && p.compounds.includes(c)) return true;
    this.host.flash(this.project === p ? `The SI project changed meanwhile (Undo, or a change from outside). The ${what} was not put in: do it again.`
      : `The SI project was closed or another one was opened meanwhile. The ${what} was not put in.`, 7000);
    return false;
  }

  /**
   * In its turn in the queue, a change to a compound checks it is still in the project: a reload that
   * ended after the change was asked for put new compounds in, and the old one's change is refused.
   */
  private stillIn(p: SiProject, c: SiCompound): void {
    if (!p.compounds.includes(c)) throw new SiProjectError(READ_AGAIN);
  }

  /** The clipboard read (or a paste event's), with a message when it can't be. */
  private async clipboard(e?: ClipboardEvent): Promise<Pasted | null> {
    try { return await this.host.readClipboard(e); } catch (err) { this.host.flash(`The clipboard could not be read: ${err instanceof Error ? err.message : String(err)}`); return null; }
  }

  /** Paste ▸ a spectrum (Mnova's metafile kept beside its SVG; a PDF or picture as it is), its type picked with one click. */
  private async pasteSpectrum(c: SiCompound, e?: ClipboardEvent): Promise<void> {
    const keys = { moved: false, stop: () => {} };
    try { await this.pasteSpectrumNow(c, e, keys); }
    // (a paste into the spectra list: the page is drawn again after it, with a new list, and the chooser gave the keys
    // back to the old one; the new one gets them, so the next Ctrl+V pastes the next spectrum, issue #891. Never when
    // the person has moved on to another box since the chooser closed)
    finally { keys.stop(); if (e && !keys.moved) this.focusSpectraList(c); }
  }

  /** Watches for the keys going to anything but a spectra list (or nowhere), from now until `stop`. */
  private watchKeys(keys: { moved: boolean; stop: () => void }): void {
    const elsewhere = (x: EventTarget | null): boolean => x instanceof HTMLElement && x !== document.body && !x.classList.contains('si-att-list');
    if (elsewhere(document.activeElement)) keys.moved = true;
    const on = (ev: FocusEvent): void => { if (elsewhere(ev.target)) keys.moved = true; };
    document.addEventListener('focusin', on, true);
    keys.stop = () => document.removeEventListener('focusin', on, true);
  }

  /** The keys to the compound's spectra list, when its page shows and nothing else on the page has them. */
  private focusSpectraList(c: SiCompound): void {
    if (this.pick.kind !== 'compound' || this.pick.id !== c.id) return;
    const now = document.activeElement;
    if (now instanceof HTMLElement && now !== document.body && now.isConnected && !now.classList.contains('si-att-list')) return;
    this.page.querySelector<HTMLElement>('.si-field[data-key="spectra"] .si-att-list')?.focus({ preventScroll: true });
  }

  private async pasteSpectrumNow(c: SiCompound, e?: ClipboardEvent, keys?: { moved: boolean; stop: () => void }): Promise<void> {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    // (the project as it is now: Undo, or another change read back from the files, while the spectrum is read or its
    // kind is asked replaces the compound in memory, and this one, `c`, would then be saved over it as it was)
    const rev = p.revision;
    // (read at once: a paste event's data is only there while the event is being handled, not after the saves on their way are waited for)
    const reading = this.clipboard(e);
    await this.commitAll();
    const got = await reading;
    if (!got) return;
    let main: { ext: string; bytes: Uint8Array } | null = null;
    let original: Uint8Array | null = null;
    let how: Parameters<typeof keptLine>[0] = 'picture';
    if (got.kind === 'picture') {
      if (got.mime === 'image/x-emf') {
        const { emfToSvg } = await import('../render/emf-read');
        const svg = emfToSvg(got.bytes);
        if (svg) { main = { ext: 'svg', bytes: new TextEncoder().encode(svg.svg) }; original = got.bytes; how = svg.vectors > 0 ? 'svg' : 'emf-picture'; }
        else { this.host.flash('The copied spectrum could not be read. Copy it in Mnova again (Enhanced Windows Metafile), or save it as a PDF and add it with Insert ▸ Spectra.', 8000); return; }
      } else if (got.mime === 'application/pdf') { main = { ext: 'pdf', bytes: got.bytes }; how = 'pdf'; }
      else if (got.mime === 'image/svg+xml') { main = { ext: 'svg', bytes: got.bytes }; how = 'svg'; }
      else {
        const ext = got.mime === 'image/jpeg' ? 'jpg' : got.mime === 'image/png' ? 'png' : '';
        const bytes = ext ? got.bytes : await pngOf(got.bytes, got.mime);
        if (!bytes) { this.host.flash('The copied picture could not be read.'); return; }
        main = { ext: ext || 'png', bytes };
      }
    } else if (got.kind === 'drawing') {
      const files = await this.host.drawingFiles(got.doc);
      if (files) { main = { ext: 'svg', bytes: new TextEncoder().encode(files.svg) }; how = 'svg'; }
    }
    if (!main) { this.host.flash('The clipboard has no spectrum. Copy the spectrum in Mnova (or a PDF or picture) first, then paste.', 6000); return; }
    // (fluorine in the structure, from the formula its page worked out already; that formula drops
    // isotope labels, so a labeled structure's is taken from its facts, which keep them: [18F])
    const mol = p.hasStructure(c) ? await p.readStructure(c).catch(() => null) : null;
    const analyzed = mol === null ? undefined : this.analyzed.get(mol);
    let formula = analyzed?.formula ?? '';
    if (mol !== null && analyzed?.labeled) {
      // (facts that can't be read leave the formula as worked out, labels dropped: a ¹³C- or
      // D-labeled compound with fluorine still gets its ¹⁹F guess; only a guess, the chemist picks)
      formula = (await this.cachedFacts([mol]))[0]?.info?.formula || formula;
      if (this.project !== p || !p.compounds.includes(c)) { this.host.flash(PASTE_AGAIN, 7000); return; }
    }
    const guess = guessPastedType(c, hasFluorine(formula));
    const type = await askChoice<string>(`Paste Spectrum into ${this.idOf(c)}`, 'What kind of spectrum is it? (Enter takes the outlined guess.)',
      [...SPECTRUM_TYPES.map((t) => ({ value: t as string, label: PASTE_TYPE_LABELS[t], primary: t === guess })), { value: '', label: 'Cancel' }], '');
    if (keys) this.watchKeys(keys);
    if (!type) return;
    const m = main;
    let saved = false;
    let back = 0;
    if (p.revision !== rev || this.project !== p || !p.compounds.includes(c)) { this.host.flash(PASTE_AGAIN, 7000); return; }
    await this.act(async () => {
      const def = ALL_FIELDS.get('spectra')!;
      // (a page without the field: adding it brings back the spectra kept from when it was taken off, as adding back
      // any field brings back its value (addField), and they print again; they are said in the message, so none is a surprise)
      if (!fieldKeys(c).includes('spectra')) {
        back = (Array.isArray(valuesOf(c).spectra) ? (valuesOf(c).spectra as unknown[]) : []).filter((x) => x && typeof x === 'object' && !Array.isArray(x)).length;
      }
      const subdir = def.subdir || 'spectra';
      const stem = pastedStem(type);
      // (a name whose stem no picture there has, whatever its extension: the pasted original, an .emf or
      // .cdxml of the same stem, is never one that belongs to another spectrum; as SI Assistant names them)
      const taken = async (base: string): Promise<boolean> => {
        for (const x of new Set([m.ext, ...PASTED_EXTS])) if (await p.folder.exists(`${c.folder}/${subdir}/${base}.${x}`)) return true;
        return false;
      };
      let base = stem;
      for (let n = 2; await taken(base); n++) base = `${stem} (${n})`;
      const name = `${base}.${m.ext}`;
      await p.attachListed(c, { key: 'spectra' }, subdir, [{ name, bytes: m.bytes, ...(original ? { original: { ext: 'emf', bytes: original } } : {}), item: (file) => ({ file, type, title: '', struct_caption: '' }) }]);
      this.forgetThumbs(p);
      saved = true;
    });
    // (act says why when it could not save: that is not covered over)
    const kept = back === 0 ? '' : back === 1 ? ' The spectrum kept from before is back on the page too.' : ` The ${back} spectra kept from before are back on the page too.`;
    if (saved) this.host.flash(`Pasted a ${PASTE_TYPE_LABELS[type as keyof typeof PASTE_TYPE_LABELS] ?? type} spectrum into ${this.idOf(c)}. ${keptLine(how)}${kept}`, back ? 9000 : 6000);
  }

  /** Paste ▸ the copied structure (ChemDraw, Chemweave, or a molfile) as the compound's structure. */
  private async pasteStructure(c: SiCompound, e?: ClipboardEvent): Promise<void> {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    const rev = p.revision;
    const got = await this.clipboard(e);
    if (!got) return;
    let molblock: string | null = null;
    let molNotes: string[] = [];
    if (got.kind === 'drawing') {
      // (a ChemDraw element list, [C,N], is a query with no formula, refused as a molfile's atom list is:
      // the drawing holds one with no label text as a plain carbon)
      const listed = pastedDrawingRefusal(pastedElementLists(got.doc));
      if (listed) { this.host.flash(listed, 8000); return; }
      const m = this.host.molfileOf(got.doc.contents());
      if (!m.molblock) { this.host.flash(m.problem ?? 'The copied drawing could not be read as one structure.', 6000); return; }
      molblock = m.molblock;
      molNotes = m.notes ?? [];
    } else if (got.kind === 'text' && got.text.includes('M  END')) {
      // (an atom list is a query with no formula, refused as the Live Link refuses one; other query
      // features the reader narrows are said after it is in)
      const q = pastedMolfileQueries(got.text);
      if (q.refused) { this.host.flash(q.refused, 8000); return; }
      const contents = this.host.contentsOf(got.text);
      const m = contents ? this.host.molfileOf(contents) : null;
      molblock = m?.molblock ?? null;
      molNotes = [...q.notes, ...(m?.notes ?? [])];
    }
    if (!molblock) { this.host.flash('The clipboard has no structure. Copy one in ChemDraw or Chemweave first, then paste.', 6000); return; }
    if (p.hasStructure(c)) {
      const go = await askChoice('Paste Structure', `Replace ${this.idOf(c)}’s structure with the copied structure? (Use Edit ▸ Undo to restore it.)`, [{ value: 'go', label: 'Replace', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
      if (go !== 'go') return;
    }
    if (!this.sameCompound(p, c, rev, 'structure')) return;
    // (a page whose structure could not be read, or isn't shown yet: one in the file is asked about)
    await this.putStructure(p, c, molblock, this.shownMols.get(c) ?? '', molNotes);
  }

  /** Structure from Name or SMILES (structure-from-name.ts, as Document mode asks it), in the SI's drawing style; null when cancelled or not read (said). */
  private fromName(where: string): Promise<{ contents: Contents; notes: string[] } | null> {
    const to = this.host.toStructure;
    if (!to) { this.host.flash('Structure from Name works in the app (its name reader isn’t here).'); return Promise.resolve(null); }
    return askStructureFromName({ toStructure: to, style: this.host.siStyle(), flash: (m, ms) => this.host.flash(m, ms), ok: 'Insert', where });
  }

  /** The name reader's notes on a structure put in (after it is in, as Document mode says them). */
  private nameNotes(notes: string[]): void {
    if (notes.length) this.host.flash(notes.join(' '), 8000);
  }

  /** Home ▸ Structure ▸ Structure from Name: the compound's structure from a name, SMILES or CAS RN (asked before one it has is replaced); one step of Undo. */
  private async structureFromName(c: SiCompound): Promise<void> {
    const p = this.project!;
    if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    await this.commitAll();
    const rev = p.revision;
    const got = await this.fromName(`It becomes ${this.idOf(c)}’s structure.`);
    if (!got || this.project !== p) return;
    const m = this.host.molfileOf(got.contents);
    if (!m.molblock) { this.host.flash(m.problem ?? 'The structure could not be read as one structure.', 6000); return; }
    if (p.hasStructure(c)) {
      const go = await askChoice('Structure from Name', `Replace ${this.idOf(c)}’s structure with this one? (Use Edit ▸ Undo to restore it.)`, [{ value: 'go', label: 'Replace', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
      if (go !== 'go' || this.project !== p) return;
    }
    if (!this.sameCompound(p, c, rev, 'structure')) return;
    // (the name reader's notes once the structure is in, never when it couldn't be saved)
    await this.putStructure(p, c, m.molblock, this.shownMols.get(c) ?? '', [...got.notes, ...(m.notes ?? [])], 'Structure from Name');
  }

  private async addFiles(c: SiCompound, def: FieldDef): Promise<void> {
    const p = this.project!;
    const files = await this.host.pickFiles(def.key === 'spectra' ? 'Spectra (PDF or pictures)' : 'Files (PDF or pictures)', ['pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'svg']);
    if (!files.length) return;
    await this.act(async () => {
      await p.attachListed(c, { key: def.key }, def.subdir || 'files', files.map((f) => ({
        name: f.name, bytes: f.bytes,
        item: (file: string): Json => (def.key === 'spectra' ? { file, type: guessSpectrum(file), title: '', struct_caption: '' } : { file, caption: '', placement: 'inline', label: '' }),
      })));
      this.forgetThumbs(p);
    });
  }

  // ---------------------------------------------------------------- libraries

  private async structureIn(c: SiCompound): Promise<{ molfile: string; smiles: string; unit?: string; parts?: string; formula: string; mw: number; drawing?: Contents; label: string; name: string } | null> {
    const p = this.project!;
    const mol = await p.readStructure(c);
    if (!mol) return null;
    const [smiles, a, polymer] = await Promise.all([this.host.smiles(mol), this.host.analyze(mol), this.host.polymer?.(mol)]);
    // (a polymer the engine couldn't write as one is left out, not kept as the molecule one unit makes)
    if (!smiles || polymer === null) return null;
    return { molfile: mol, smiles, formula: a?.formula ?? '', mw: a?.mw ?? 0, ...(polymer ? { ...polymer, formula: '', mw: 0 } : {}), drawing: this.host.contentsOf(mol) ?? undefined, label: this.idOf(c) === 'ID?' ? '' : this.idOf(c), name: compoundName(c) };
  }

  /** Keep these compounds' structures in the Compound Library, with their SI IDs, and this project as where they appear. */
  private async toLibrary(list: SiCompound[]): Promise<void> {
    const p = this.project!;
    const ins = (await Promise.all(list.map((c) => this.structureIn(c)))).filter((x): x is NonNullable<typeof x> => !!x);
    if (!ins.length) { this.host.flash('None of these compounds has a structure yet.'); return; }
    const lib = await this.host.library();
    const { addStructures } = await import('./compound-library');
    const { noteMentions } = await import('../library/library');
    let added = 0, known = 0;
    lib.change((d) => {
      const got = addStructures(d, ins, p.key);
      added = got.added.length;
      known = got.known.length;
      return noteMentions(got.lib, p.key, ins.map((x) => ({ smiles: x.smiles, molfile: x.molfile, ...(x.label ? { label: x.label } : {}) })));
    });
    const { notSavedYet } = await import('./message-wait');
    const unsaved = notSavedYet(lib.unsavedWhy?.() ?? '');
    this.host.flash(`Compound Library: ${added} added${known ? `, ${known} already there` : ''}. Each lists this SI project as where it appears.${unsaved}`, unsaved ? 9000 : 6000);
    lib.sayIfNotSaved?.();
  }

  /** A new compound page with a compound from the Compound Library. */
  private async fromLibrary(d: SiSection | null): Promise<void> {
    const p = this.project!;
    if (!d) return;
    const lib = await this.host.library();
    const picked = await pickFromList<LibCompound>('From Compound Library', lib.now.compounds, (x) => `${x.label ? x.label + '  ' : ''}${x.name || formulaCharacters(x.formula)}`, (x) => `${formulaCharacters(x.formula)} · MW ${x.mw ? x.mw.toFixed(2) : '?'}`, lib.problem || 'Your Compound Library is empty: Add to Compound Library (here, or from a drawing) keeps structures there.');
    if (!picked.length) return;
    await this.act(async () => {
      let last: SiCompound | null = null;
      for (const x of picked) {
        const made = await p.addCompound(d.id, undefined, x.name);
        if (x.molfile) await p.setStructure(made, x.molfile);
        last = made;
      }
      if (last) this.pick = { kind: 'compound', id: last.id };
    });
  }

  /** Cite references from My Library in a compound's References field (they join the project's references). */
  private async citeFromLibrary(c: SiCompound | null): Promise<void> {
    const p = this.project!;
    const lib = await this.host.library();
    const picked = await pickFromList<LibReference>('Cite from My Library', lib.now.references, (r) => r.title || r.doi || 'Untitled', (r) => [authorShown(r.authors[0] ?? ''), r.journal, r.year].filter(Boolean).join(', '), lib.problem || 'My Library has no references yet: add them in References ▸ My Library.');
    if (!picked.length) return;
    let done = false;
    await this.act(async () => {
      const ids: string[] = [];
      for (const r of picked) {
        const ref: Json = { type: r.type, authors: r.authors, title: r.title, journal: r.journal, year: r.year, volume: r.volume, issue: r.issue, pages: r.pages, doi: r.doi, url: r.url, publisher: r.publisher, note: r.note };
        ids.push(await p.addReference(ref));
      }
      if (c) {
        if (!fieldKeys(c).includes('references')) await p.addField(c, { key: 'references' });
        // (a value that is missing, or not of the form a references field has, starts as an empty one)
        const now = valuesOf(c).references;
        const v: Json = now && typeof now === 'object' && !Array.isArray(now) ? (now as Json) : { text: '', refs: [] };
        const refs = Array.isArray(v.refs) ? (v.refs as string[]) : [];
        await p.setValue(c, 'references', { ...v, refs: [...refs, ...new Set(ids.filter((i) => !refs.includes(i)))] });
      }
      done = true;
    });
    // (not when it could not be saved: act said why)
    if (!c && done) this.host.flash(`No compound is selected, so ${picked.length === 1 ? 'it was' : `${picked.length} were`} added to the project’s reference list only.`);
  }
}

/** A formula with its numbers set low, and an isotope's mass number high: C9H12O2 → C₉H₁₂O₂, C8[13C]H10 → C₈¹³CH₁₀. */
export function formulaNode(f: string): Node {
  const span = el('span', 'si-formula');
  // (an ion's charge, written after a space as the analysis gives it, "C10H8N2 2+", or a sign at the
  // end, "C2H3O2−": raised, its number too, never a count to subscript)
  const ch = chargeAtEnd(f);
  const body = ch ? ch.body.trimEnd() : f;
  for (const part of body.split(/(\[\d+[A-Z][a-z]?\]|\d+)/)) {
    if (!part) continue;
    const iso = /^\[(\d+)([A-Z][a-z]?)\]$/.exec(part);
    if (iso) span.append(el('sup', '', iso[1]), document.createTextNode(iso[2]));
    else if (/^\d+$/.test(part)) span.append(el('sub', '', part));
    else span.append(document.createTextNode(part));
  }
  if (ch) span.append(el('sup', '', (ch.size + ch.sign).replace('-', '−')));
  return span;
}

/** Put an object's own values back as they were (`was`, a copy): the object stays the same one, as others hold it. */
function putBack(o: Json, was: Json): void {
  for (const k of Object.keys(o)) if (!(k in was)) delete o[k];
  Object.assign(o, was);
}

/** The fields shown with `k` shown too: just before the first field shown that comes after it in the full list (the order chosen is kept). */
function withColumn(shown: string[], k: string, all: string[]): string[] {
  if (shown.includes(k)) return shown;
  const after = all.slice(all.indexOf(k) + 1);
  const at = shown.findIndex((x) => after.includes(x));
  const out = [...shown];
  out.splice(at < 0 ? out.length : at, 0, k);
  return out;
}

/** What is said of files that could not be read, so were not added. */
function notAdded(failed: string[]): string {
  const one = failed.length === 1;
  return `Could not read ${failed.join(', ')}, so ${one ? 'it was' : 'they were'} not added. Check that ${one ? 'the file is' : 'the files are'} on this computer (not online-only) and not open in another program, then add ${one ? 'it' : 'them'} again.`;
}

function shortRef(r: Json): string {
  const a = Array.isArray(r.authors) && r.authors.length ? groupName(String(r.authors[0])) ?? String(r.authors[0]).split(',')[0] : '';
  return [a && (Array.isArray(r.authors) && r.authors.length > 1 ? `${a} et al.` : a), partText(r.journal), partText(r.year)].filter(Boolean).join(', ') || partText(r.title) || partText(r.doi);
}

/** "2b_13C.pdf" is a ¹³C NMR spectrum; "2h_IR.pdf" an IR one (2h a compound's number); "3a_29Si{1H}.pdf" a ²⁹Si one (Other NMR). */
export function guessSpectrum(name: string): string {
  if (/hplc|sfc/i.test(name)) return 'HPLC/SFC';
  if (/(?:^|[^a-z0-9])ir(?:[^a-z0-9]|$)/i.test(name)) return 'IR';
  if (twoD(name)) return '2D NMR';
  // (each nucleus in NUCLEI, standing on its own: 29Si, 15N, 2H… are NMR spectra of their own kind, not proton ones)
  // (a compound's number that reads as one, "1h_HRMS", "11b_C13", only when the name says nothing else)
  const ofNmr = (n: string): string => ((SPECTRUM_TYPES as readonly string[]).includes(n) ? n : 'Other NMR');
  const said = nucleiInFileName(name, { isStrict: true })[0] ?? nucleusSaid(name);
  if (said) return ofNmr(said);
  if (/(?:^|[^a-z0-9])ftir(?:[^a-z0-9]|$)/i.test(name)) return 'IR';
  if (otherMeasurement(name)) return 'Other';
  const seen = nucleiInFileName(name)[0];
  if (seen) return ofNmr(seen);
  return '1H';
}

/** The text box the caret is in now: the page may have been drawn again since. */
const boxOfCaret = (): HTMLElement | null => { const n = getSelection()?.anchorNode; return (n instanceof HTMLElement ? n : n?.parentElement)?.closest<HTMLElement>('.si-rich') ?? null; };

/** What a box is about to do (typing, a paste, a word deleted, Bold), to be done a moment later where the caret then is; null for what is let through (Undo, which is the project's). */
export function typedAgain(e: InputEvent): (() => void) | null {
  const run = (command: string, text?: string) => () => { document.execCommand(command, false, text); };
  const simple = ({ insertParagraph: 'insertParagraph', insertLineBreak: 'insertLineBreak', deleteContentBackward: 'delete', deleteContentForward: 'forwardDelete', deleteByCut: 'delete', deleteContent: 'delete', formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatSubscript: 'subscript', formatSuperscript: 'superscript' } as Record<string, string>)[e.inputType];
  if (simple) return run(simple);
  const way = /^delete(Word|SoftLine|HardLine)(Backward|Forward)$/.exec(e.inputType);
  if (way) return () => { getSelection()?.modify('extend', way[2].toLowerCase(), way[1] === 'Word' ? 'word' : 'lineboundary'); document.execCommand('delete'); };
  if (!e.inputType.startsWith('insert') || e.inputType === 'insertCompositionText') return null;
  const html = e.dataTransfer?.getData('text/html') ?? '', text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
  const box = (e.target as HTMLElement).closest<HTMLElement>('.si-rich');
  // (cleaned as a paste is: a page's own pictures, links and scripts are not put in)
  const clean = html && (e.target as HTMLElement).isContentEditable ? htmlFor(box ?? (e.target as HTMLElement), html) : null;
  // (words alone go in as the copied text has them, its lines too, as when pasted)
  if (clean?.html && (clean.out || !text || hasFormatting(clean.html))) return () => { const to = boxOfCaret(); if (to) putHtml(to, clean.html); else document.execCommand('insertHTML', false, clean.html); };
  // (nothing left of it, a picture of a page alone: not the browser's own drop either, which would put it in as it is)
  if (clean && (clean.out || !text)) return () => {};
  return text ? run('insertText', text) : null;
}

/**
 * The page's boxes by what tells them apart (kind, label, tip, class and place among
 * those alike), so the one that had the keys can be found again when the page is drawn again.
 */
function focusKeys(root: HTMLElement): Map<string, HTMLElement> {
  const seen = new Map<string, number>();
  const out = new Map<string, HTMLElement>();
  for (const e of root.querySelectorAll<HTMLElement>('input, select, textarea')) {
    const base = [e.tagName, (e as HTMLInputElement).type ?? '', e.getAttribute('aria-label') ?? '', e.title, e.className].join('|');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.set(`${base}#${n}`, e);
  }
  return out;
}

/** A mention's kind from its id's start, for tables, figures and schemes. */
const OBJECT_WORDS: Record<string, string> = { 't-': 'Table', 'f-': 'Figure', 'k-': 'Scheme' };

/** Check items in a list (searchable); resolves with those checked (none when cancelled). */
export function pickFromList<T>(title: string, items: T[], main: (x: T) => string, sub: (x: T) => string, empty: string): Promise<T[]> {
  return new Promise((resolve) => {
    const d = el('dialog', 'ask si-pick');
    const form = el('form');
    form.method = 'dialog';
    form.append(el('h2', '', title));
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Search';
    search.setAttribute('aria-label', 'Search');
    const list = el('div', 'si-pick-list');
    const chosen = new Set<T>();
    const fill = (): void => {
      // (compatibility form: a formula shown C₈H₁₀ is found by typing C8H10; and a typed − finds a stored -, as in the Compound Library)
      const find = (t: string) => t.normalize('NFKC').toLowerCase().replaceAll('−', '-');
      const q = find(search.value.trim());
      const rows = items.filter((x) => !q || find(main(x) + ' ' + sub(x)).includes(q)).slice(0, 400).map((x) => {
        const l = el('label', 'si-pick-row');
        const box = el('input');
        box.type = 'checkbox';
        box.checked = chosen.has(x);
        box.addEventListener('change', () => { if (box.checked) chosen.add(x); else chosen.delete(x); ok.disabled = !chosen.size; });
        l.append(box, el('span', '', main(x)), el('small', 'muted', sub(x)));
        return l;
      });
      list.replaceChildren(...(rows.length ? rows : [el('p', 'muted', items.length ? 'Nothing matches.' : empty)]));
    };
    search.addEventListener('input', fill);
    const buttons = el('div', 'ask-buttons');
    const ok = el('button', 'primary', 'Add');
    ok.type = 'submit';
    ok.value = 'ok';
    ok.disabled = true;
    // (not a submit button: Enter in the Search box takes the form's first one, which would be Cancel and drop the ticked rows)
    const cancel = el('button', '', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => d.close('cancel'));
    buttons.append(cancel, ok);
    form.append(search, list, buttons);
    d.append(form);
    document.body.append(d);
    d.addEventListener('close', () => { d.remove(); resolve(d.returnValue === 'ok' ? [...chosen] : []); });
    fill();
    d.showModal();
    search.focus();
  });
}

/** A table's or figure's card under a section's text on the SI page. */
/** An id for each project as it is open now (SiMode.figureMark). */
const OPEN_IDS = new WeakMap<SiProject, string>();
const OBJECT_CARDS = '.si-table-card[data-table], .si-figure-card[data-figure]';
/** How far down the preview's window a figure's caption is put (its picture above it shows). */
const FIGURE_AT = 0.6;
/** How long after a table or figure is picked the SI page's own scrolling isn't followed (it brings the cell into view). */
const PICK_HOLD = 800;

/** The mark the compile gives a table's or figure's caption (siMark of its id), for its card on the SI page; null for anything else. */
function objectMarkOf(e: HTMLElement): string | null {
  if (!e.matches(OBJECT_CARDS)) return null;
  const id = e.dataset.table ?? e.dataset.figure;
  return id ? siMark(id) : null;
}
