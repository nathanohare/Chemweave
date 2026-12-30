// The open files, one tab each: drawings (ChemDraw files), slide decks (PowerPoint files),
// sheets (Excel workbooks, CSV and SD files) and documents (Word files).
// The tab showing has its drawing, or its current slide, in the app's one document, so every
// tool works the same everywhere; the other tabs wait in documents of their own (Doc.swap).
// New, Open, Save, Save As, Close and the unsaved-changes questions go through here.

import { flippedContents } from './document/shown-figure';
import { startsAsCdxml } from './io/cdxml-sniff';
import { isPictureNote, isPivotLostNote } from './io/picture-note';
import { flattenFile, flattenNote, type Flattened } from './io/molfile-3d';
import { applyDesign, newDocDesign } from './document/themes';
import { Doc, carryStereo, keepOnPage, type Contents, type PageSetup } from './model';
import { visibleRepeatGroups, withoutIons } from './chem/polymer';
import { STEREO_LEFT_OUT, stereoReady, stereoReadyFor } from './chem/off-screen-stereo';
import { atFirstPage } from './page-grid';
import { Deck, type SlideSize, type Master } from './deck/deck';
import { refreshZooms, zoomsReady } from './deck/zoom';
import { Workbook, type Sheet, type CellStyle } from './sheet/workbook';
import { colOf, rowOf } from './sheet/refs';
import { sdfLeavesText } from './io/sdf-plan';
import { DocFile } from './document/doc-file';
import { newDocument, usedObjects, type DocText } from './document/document';
import type { DocStyle } from './style';
import type { SiProject } from './si/project';
import type { View } from './render/renderer';
import { readCdxml, DamagedCdxml, skippedText } from './io/cdxml';
import { writeCdxml, WriteOptions } from './io/cdxml-write';
import { staleStereoLabels } from './io/stale-stereo';
import { picturesDecoded } from './render/images';
import { cdxToCdxml, cdxmlToCdx, isCdx } from './io/cdx';
import { PICTURE_OPEN_ONLY, drawingInPicture, isPdf, isPictureFile } from './io/picture-drawing';
import { chemFormatOf, flattenScene, FOREIGN_EXTENSIONS, queryNotes, readScene, sceneToDoc, SOLID_FORMATS, writeChemDoodleJson, writeCmlFile, writeKetFile, writeMolFile, writeMrvFile, writeRxnFile, writeSdfFile, type ChemFormat, type FScene } from './io/chem-formats';
// the PowerPoint writer loads the first time slides are saved
import type { PptxOptions } from './io/pptx-write';
import { PASSWORD_NOTE, odfWithPassword, passwordKind, zipHas } from './io/ooxml';
import { pathKey, samePath, sameRef } from './io/same-path';
import { inTime } from './keep/store';
import { siSlowNote, unlessStuck } from './si/closing';
import { askOpen, shownPath } from './ui/confirm';
import { onOtherComputerThan } from './io/network-place';
import { isOwnWorkspace, rememberOwnWorkspace } from './io/own-workspaces';
import { isXls, isOds, excelLimitNote, ODF_PASSWORD_NOTE } from './io/sheet-sniff';
import { DOC_OPEN_ONLY, documentSaveNote, isOtherDocument } from './io/doc-sniff';
import { hasChangesAnywhere } from './document/revisions';
import { adoptSaved } from './io/document-file';
import {
  FileRef, FileHandle, FileType, CDXML, CDX, CDS, MOL, RXN, MRV, KET, CML, CDJSON, CHEM_EXCHANGE, PPTX, SLIDES_OPEN_ONLY, XLSX, XLSM, SHEET_OPEN_ONLY, CSV, SDF, DOCX, RTF, ODT, CHEMSI, TABLE_TEXT_EXTENSIONS, openBytesDialog, readOpenedPath, saveFileDialog, writeFile, canSaveInPlace, askSaveChanges, holdSaveQuestion, saveQuestionOpen,
  showError, withExtension, extensionOf, baseName, readPath, pathExists, stampOf, sameFile, fileThereAlready, savesInBrowser, realPath,
} from './io/files';
import type { OpenFiles } from './io/save-copy';
import type { FileStamp } from './keep/recovery';
import { WORKSPACE, workspaceText, parseWorkspace, folderOf, joinPath, relativeTo, resolveIn, freeName, safeFileName, type WorkspaceEntry } from './io/workspace-file';
import { besideIn, bothLive, type SplitPair } from './ui/split-screen';
import { questionOpen } from './ui/window-drop';
import { pushAll } from './io/min-max';

/** Design is a deck of one page (a TOC graphic, poster or diagram) with design tools. */
export type Mode = 'drawing' | 'slides' | 'sheet' | 'document' | 'design' | 'si';

/** How long opening a file waits for the same file's earlier open to finish before opening it anyway. */
const OPEN_WAIT_MS = 30_000;
/** Why a file isn't saved over: another save to it doesn't end, and would put its own contents there once it did. */
const STILL_SAVED = 'Another save to this file has not finished. Try again in a moment, or choose another name.';
/** Whether `done` came within `ms`. */
async function within(done: Promise<void>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const settled = await Promise.race([done.then(() => true), new Promise<boolean>((r) => { timer = setTimeout(() => r(false), Math.max(0, ms)); })]);
  clearTimeout(timer);
  return settled;
}
/** A browser's file read again after a save to it; `unsaved`: the save left it empty, and these are the bytes from before. */
type SavedSince = { bytes: Uint8Array; stamp?: FileStamp; unsaved?: boolean };

export interface Tab {
  id: number;
  mode: Mode;
  /** File name shown on the tab. */
  name: string;
  ref: FileRef;
  /** A drawing's document while another tab is showing. */
  stash: Doc;
  deck: Deck | null;
  book: Workbook | null;
  document: DocFile | null;
  /** SI projects: the project (a folder Chem SI Assistant reads too). Every change is saved to it as it is made. */
  si: SiProject | null;
  /** Zoom and scroll, kept while another tab shows. */
  view: View | null;
  /** Opened from a V3000 molfile, SD or RXN file, so saved back as V3000. */
  v3000?: boolean;
  /** Opened from a Ketcher file named .json (ChemDoodle's extension too), so saved back to it as Ketcher. */
  ketJson?: boolean;
  /** A Word file (.docx) opened under an RTF or OpenDocument name: Save asks for a file, a .docx first, and never turns the original into a format that keeps less. */
  /** The person has saved this workbook under a name that keeps no macros. */
  macrosLeftOut?: boolean;
  wordInside?: boolean;
  /** The view was a slide or page fitted to the window: fit it again on coming back (the window may have changed size). */
  fitted?: boolean;
  /** Sheets and documents: the selection and scroll, kept while another tab shows. */
  sheetState: unknown;
  dirty: boolean;
  /** Drawings: the app document's version last seen while this tab showed. */
  seen: number;
  /** Slides, sheets and documents: the change count when last saved. */
  savedEdits: number;
  /** View > Document > New Window: the tab whose document this tab shows too (null for the tab that owns its file). */
  windowOf: Tab | null;
  /** When its file on disk last changed and its size, as last opened or saved here (to notice changes made elsewhere). */
  stamp: FileStamp | null;
  /** Recovered or restored with a file path but no stamp: the first save checks before writing over it. */
  stampUnknown?: boolean;
  /** AutoSave switched on or off for this tab (File > AutoSave), or null to follow AutoSave and Recovery Options. */
  autoSave: boolean | null;
  /** Drawings: counts changes, so AutoSave and recovery copies know when there is something new. */
  changes: number;
  /** When it was last saved here, and whether AutoSave did it (shown on the tab). */
  savedAt: number;
  savedHow: SaveHow | null;
  /** Made by New (or the drawing the app starts with), not opened from a file: while untouched, an opened file takes its place. */
  fresh?: boolean;
}

/** A save the person asked for, or one AutoSave made. */
export type SaveHow = 'saved' | 'autosaved';

/** Given by a workspace for each file it lists: a workspace among them puts here the tab it was showing, and what was beside it, instead of bringing it to the front. */
interface Listing { shown: { show: Tab; pair: SplitPair<Tab> | null } | null }

/** Where a tab opened from a file goes: `behind` the tab showing, without coming to the front; `made` is the tab, once made. */
interface OpenAt {
  behind?: boolean;
  made?: Tab;
  /** Asked as the tab opened would come to the front: true keeps it behind (and sets `kept`). */
  keepBehind?: () => boolean;
  kept?: boolean;
  /** Set when the tab opened isn't the file itself (a damaged drawing opened anyway). */
  notTheFile?: boolean;
  /** Set when the file had a tab already, which was gone to: no tab was made. */
  there?: boolean;
  /** The browser's handles found to be this same file as it was opened again while it was still opening. */
  handles?: ReadonlySet<FileHandle>;
  /** The workspace that lists the file (openWorkspaceFiles). */
  listedBy?: Listing;
  /** Given a list, each tab made for the file is added to it (a workspace's: every one it opened), never one opened meanwhile by hand. */
  into?: Tab[];
}

export interface WorkspaceHooks {
  /** A 3-D molfile laid out flat with its stereochemistry kept, by the chemistry engine (src/io/molfile-3d.ts); left out where there is no engine. */
  flattenMolfile?(molblock: string): Promise<Flattened>;
  /** A canvas in the split screen, beside a document or sheet, was asked for: it gets the keys and menus there. */
  besideKeys?(tab: Tab): void;
  /** Before another tab shows: finish any typing, remember the view. */
  leave(tab: Tab): void;
  /**
   * The split screen's drawing beside a document or sheet is about to go out of the app's
   * document (the split closes or changes, or its tab is closed): what is half drawn in it ends
   * there, as on leaving a tab.
   */
  paneLeave?(tab: Tab): void;
  /** Another tab came into the split screen's canvas beside the document or sheet showing (its file reloaded): draw it there. */
  paneEntered?(tab: Tab): void;
  /** A structure for a figure or cell is being drawn now (Done or Cancel still to come). */
  drawingStructure?(): boolean;
  /** After a tab shows. `opened` is true for a file just opened or a new tab. */
  enter(tab: Tab, opened: boolean): void;
  /** Tabs were added, closed, renamed, or their unsaved marks changed. */
  changed(): void;
  flash(msg: string, ms?: number): void;
  /** Pictures of drawings for PowerPoint files (the app draws them). */
  pptx: Omit<PptxOptions, 'title'>;
  /** Text widths for saving ChemDraw files. */
  measure: WriteOptions['textMeasure'];
  /** Reading and writing sheet files (.xlsx, .csv, .sdf). */
  sheets: {
    read(bytes: Uint8Array, name: string): Promise<{ book: Workbook; warnings: string[] }>;
    /** `notes`, when given, is told in sentences what the file couldn't keep (an SD file's structures). */
    /** `opts.sheet`: the sheet a CSV or SD file is of (one switched to meanwhile is not saved instead); `opts.whole`: a copy
     * only Chemweave reads (recovery, restart, version history) keeps text longer than an Excel cell holds. */
    write(book: Workbook, name: string, notes?: string[], opts?: { sheet?: Sheet; whole?: boolean }): Promise<Uint8Array | string>;
  };
  /** Reading and writing Word files. */
  documents: {
    read(bytes: Uint8Array, name: string): Promise<{ doc: DocText; warnings: string[] }>;
    /** `notes`, when given, is told what the file couldn't keep. */
    write(doc: DocText, name: string, notes?: string[]): Promise<Uint8Array>;
  };
  /** The drawing style a new tab of this kind starts with, when you have chosen one (File > Drawing Style). */
  newStyle?(mode: Mode): DocStyle | null;
  /** The page a new drawing starts with (File > Page Setup's default). */
  newPage?(): PageSetup | null;
  /** A file or workspace was opened from or saved to this path (File > Recent). */
  remember?(path: string): void;
  /** A file was opened from or saved to a file the browser keeps a handle to (File > Recent, web version). */
  rememberHandle?(handle: FileHandle): void;
  /** The master new slide decks start with (your template), or null for the plain one. */
  newMaster?(m: Master): Master | null;
  /**
   * Just before a file is written: the chance to keep what is there now (Version History) and to
   * stop when the file has been changed elsewhere since it was opened ('save-as' asks for another place).
   */
  beforeWrite?(tab: Tab, ref: FileRef, name: string, how: SaveHow): Promise<'go' | 'stop' | 'save-as'>;
  /**
   * The app's drawing area holds a structure drawn for a cell, a figure or a window, not this tab's
   * drawing: checked again just before the drawing is read for a save (beforeWrite may wait meanwhile).
   */
  drawingLent?(tab: Tab): boolean;
  /** That drawing of the tab's, set aside meanwhile (for a recovery copy); null when nothing is, or it can't be copied from there. */
  setAside?(tab: Tab): Doc | null;
  /** The write that beforeWrite answered 'go' to has ended, written or not (after saved or autoSaveFailed). */
  written?(tab: Tab, ref?: FileRef): void;
  /** Save As has a file name (`name`): anything to ask about saving under it, before it is written. Returns what that has to say, told with the save (one message takes another's place). */
  beforeSaveAs?(tab: Tab, name: string): Promise<string[]>;
  /** A file was written (`was`: where the tab's file was before, which Save As changes). */
  saved?(tab: Tab, data: Uint8Array, how: SaveHow, was: FileRef): void;
  /**
   * A file has canvas slides whose keyframes' slides were changed in PowerPoint since they were
   * saved here: keep each as the canvas (PowerPoint's changes to them left out) or PowerPoint's
   * slides (as normal slides). The canvas when there is no one to ask.
   */
  canvasEdited?(name: string, n: number): Promise<'canvas' | 'slides'>;
  /**
   * A CDXML file is damaged (cut off by a failed copy, say): say so and ask whether to cancel or
   * open what can be read anyway. Without it, a damaged file just doesn't open.
   */
  damagedFile?(name: string): Promise<'cancel' | 'open'>;
  /**
   * Saving a sheet as a CSV or SD file (`kind`) would leave out `lost` (its other sheets, formulas,
   * formatting…): keep that format, use Save As (to save a workbook instead), or cancel. Without
   * it, the file is saved in that format, and the save note says what it keeps.
   */
  valuesFile?(name: string, kind: 'csv' | 'sd', lost: string): Promise<'keep' | 'save-as' | 'cancel'>;
  /** The tab with the keys: the one in front, or a canvas beside it. */
  focused?(): Tab;
  /** Make recovery copies of these unsaved tabs now, not at the timer's next round. */
  secure?(tabs: readonly Tab[]): void;
  /** A tab's file was replaced by another tab's Save As in a browser: save what it holds under another name, or discard it ('' for no answer, which is asked again). */
  replaced?(name: string): Promise<'save' | 'discard' | ''>;
  /**
   * A sheet from a CSV or SD file saved as a workbook (`name`) has text longer than an Excel cell
   * holds, which would be shortened: true to save it so. Without it, it is saved, and the save note says so.
   */
  excelLimit?(name: string): Promise<boolean>;
  /** AutoSave couldn't write a file (no window is shown for it). */
  autoSaveFailed?(tab: Tab, message: string): void;
  /**
   * Settings ▸ General ▸ Save structures in Word / PowerPoint files as: true when `program`'s files
   * hold the structures as ChemDraw objects rather than pictures (so the save message doesn't say they are pictures).
   */
  chemdrawObjects?(program: 'Word' | 'PowerPoint'): boolean;
  /** A file was opened from disk into this tab. */
  opened?(tab: Tab): void;
  /** A ChemDraw style sheet (.cds) was opened into this drawing tab: offer its settings as a drawing style. */
  styleSheet?(tab: Tab, style: DocStyle): void;
  /** A tab (none: any) is about to close: a save just made of a file of it that is open in its own program (an embedded object) is brought in first, so it is asked about. */
  bringIn?(tab?: Tab): Promise<void>;
  /** A tab is about to close (before asking to save it): finish any typing or structure being drawn. */
  closing?(tab: Tab): void;
  /** Typing in the tab showing is held out of its cell while a data validation alert asks: the window waits for the answer. */
  typingHeld?(tab: Tab): boolean;
  /** A sheet cell (or the formula bar) is being typed in, in the tab showing. */
  typingCell?(tab: Tab): boolean;
  /** A tab was closed. */
  dropped?(tab: Tab, heir?: Tab): void;
  /**
   * SI projects kept as one file (.chemsi): whether one has changes not saved to its file, and
   * saving it (Save, AutoSave) or saving it elsewhere (Save As). Without these, an SI project
   * is a folder that saves each change as it is made.
   */
  si?: {
    dirty(tab: Tab): boolean;
    save(tab: Tab, how: SaveHow): Promise<boolean>;
    /** `another`: offer a name other than its own, whose file another tab has just replaced (askReplaced). */
    saveAs(tab: Tab, another?: boolean): Promise<boolean>;
    /** Open the SI project file at `path` (File ▸ Open, a file dropped or double-clicked); `behind`: in a tab behind the one showing. */
    open(path: string, o?: { behind?: boolean }): Promise<void>;
    /** Open an SI project file from its bytes (the web version, which keeps it in memory; `ref` is what Save writes back to). Whether it opened. */
    openBytes?(bytes: Uint8Array, name: string, ref: FileRef, stamp?: FileStamp | null): Promise<boolean>;
    /** Whether a zip holds an SI project's folder (the web version: a .zip opened or dropped opens as one). */
    isProjectZip?(bytes: Uint8Array): Promise<boolean>;
    /** Write what is being typed in the project to its working copy (before asking whether to save it); true when that has still not ended after a while. */
    flush(tab: Tab): Promise<boolean | void>;
    /** Whether a save of the project waits for a drive that has not answered for a long time. */
    stuck?(tab: Tab): boolean;
    /** What to say of a save of it that hasn't ended: where its changes are meanwhile. */
    slowNote?(tab: Tab): string;
    /** Whether the person is being asked whose version of something in the project stays (another program changed it too). */
    asking?(tab: Tab): boolean;
    /** The person chose not to save a project's changes as it closes (so they aren't offered for recovery). */
    discarded(tab: Tab): void;
    /** Don't Save was chosen for it as the window closes (the other tabs still to be asked about): an AutoSave under way stops before it replaces the file. */
    stopAutoSave?(tab: Tab): void;
    /** The save of the project under way, if there is one. */
    saving?(tab: Tab): Promise<unknown> | null;
    /** The project's file was replaced by something else (releaseHandle): it has no file now, and all of it is unsaved. */
    released?(tab: Tab): void;
    /** How many changes the project has had (it goes up with each one), to tell a change made since a question was answered. */
    changes?(tab: Tab): number;
  };
}

/** File types AutoSave leaves alone: they keep only the values of one sheet, so saving loses the rest. */
// (RTF and OpenDocument keep a document's structures only as pictures, and its fields as text, and leave its comments out)
const NO_AUTOSAVE = new Set(['csv', 'tsv', 'txt', 'sdf', 'sd', 'mol', 'rxn', 'mrv', 'ket', 'cml', 'json', 'rtf', 'odt']);

/** Whether saving the tab over its own file would leave out macros the person has not yet left out by saving it. */
export const losesMacros = (tab: Tab): boolean => !!tab.book?.macros && !tab.macrosLeftOut && extensionOf(tab.name) !== XLSM.extension;

/** What each kind of tab saves as (the first is the default). */
const SAVE_TYPES: Record<Mode, FileType[]> = { drawing: [CDXML, CDX, ...CHEM_EXCHANGE], slides: [PPTX], design: [PPTX], sheet: [XLSX, XLSM, CSV, SDF], document: [DOCX, RTF, ODT], si: [] };

/**
 * The extension a copy of a tab is written with: its own when the file type can be saved, else the mode's
 * first type; a workbook with macros (a macro-enabled template, .xltm) falls to .xlsm, which keeps them.
 * A workbook opened from a CSV or SD file, which hold one sheet's values, is copied as a workbook
 * when it has more than one sheet (`sheets`) or its sheet holds what that file leaves out (`loses`,
 * valuesFileLoses): the copy is the tab's file from then on, so nothing may be left out.
 */
export function copyExtension(mode: Mode, name: string, macros: boolean, sheets = 1, loses = false): string {
  const own = extensionOf(name);
  const oneSheetOnly = own === CSV.extension || own === SDF.extension;
  if (SAVE_TYPES[mode].some((x) => x.extension === own) && !(mode === 'sheet' && oneSheetOnly && (sheets > 1 || loses))) return own;
  return mode === 'sheet' && macros ? XLSM.extension : SAVE_TYPES[mode][0].extension;
}

/**
 * Whether a chemistry exchange file (`ext`) of a drawing would leave something of it out: those files
 * hold structures, and some of them straight arrows and text (exchangeKeeps), so anything else drawn
 * is lost. A Chemweave or ChemDraw file keeps everything, and a drawing of structures alone loses
 * nothing. A labelled repeat group is kept, as an SRU, by the files that write repeat units. With
 * `ketJson` a .json file is a Ketcher file, which is what the tab is written as.
 * (Not counted, as for a workbook copied from a CSV file: the colors, highlights and style the
 * drawing is shown with, which no exchange file keeps and the maintainer has not asked to keep.)
 */
export function drawingFileLoses(doc: Doc, ext: string, ketJson = false): boolean {
  const type = ketJson && ext === CDJSON.extension ? KET : CHEM_EXCHANGE.find((t) => t.extension === ext);
  if (!type) return false;
  // (exchangeKeeps: Marvin and Ketcher files write text and + signs; the others write none)
  const keepsText = type === MRV || type === KET;
  // (an MOL or SD file holds structures alone; an RXN or CML file the first reaction step, so only its arrow)
  const keepsArrows = type !== MOL && type !== SDF;
  const oneStep = type === RXN || type === CML;
  // (a + sign between the species is the file's own: an RXN or CML file writes one for each)
  const plusText = (c: { runs: readonly { text: string }[] }) => { const t = c.runs.map((r) => r.text).join('').trim(); return t === '+' || t === '＋'; };
  if (!keepsText && [...doc.captions.values()].some((c) => !(oneStep && plusText(c)))) return true;
  // (Marvin and Ketcher files write a caption as plain text: a caption tied to a structure, whose
  // descriptors or ID it shows and which the app keeps up to date, loses that tie)
  if (keepsText && [...doc.captions.values()].some((c) => c.attach || c.results)) return true;
  if ((!keepsArrows && doc.arrows.size > 0) || (oneStep && doc.arrows.size > 1)) return true;
  // (an arrow none of them write: curved, bent, elbowed, or glued to a structure)
  if ([...doc.arrows.values()].some((a) => a.sweep || a.bez?.length || a.elbow || a.from || a.to)) return true;
  // (a shape, picture, table or chart: no exchange file holds one. Both brackets of a labeled repeat
  // group are kept, as an SRU, by the files that write repeat units, so those two are not shapes left out)
  const kept = new Set<number>();
  // (a bracket marked with an ion's charge repeats nothing, and is written by none of them: withoutIons)
  // (an empty pair holds nothing to repeat and is written by none of them; a Marvin or Ketcher file
  // writes a repeat unit alone, so a group of one is not written there either: repeatsToWrite, docToScene)
  if (type !== CML && type !== CDJSON) for (const g of withoutIons(visibleRepeatGroups(doc))) {
    if (g.text && g.inner.length && !((type === MRV || type === KET) && g.count === 1)) { kept.add(g.label.id); kept.add(g.other.id); }
  }
  if ([...doc.shapes.values()].some((x) => !kept.has(x.id))) return true;
  // (and what the writer itself says it couldn't keep, which is what it knows best: a quadruple, ionic
  // or partial bond, a multicentre bond, enhanced stereo, a repeat label the file has no room for, a
  // label it could not read as chemistry; a file it can't write at all, such as an RXN of no reaction)
  try {
    const written = exchangeFile(doc, type, 'figure');
    return (written.notes ?? []).some((n) => !V3000_NOTE.test(n)) || written.unknown.length > 0;
  } catch {
    return true;
  }
}

/** A writer's note that the file was written in the V3000 form, which keeps everything: not something left out. */
const V3000_NOTE = /written as V3000/;

/**
 * What a CSV or SD file (`ext`) of a sheet would leave out of it: its formulas (a file of values
 * keeps only what they work out), property columns, charts or sparklines, pictures and shapes, notes
 * and comments, merged cells, tables, PivotTables, conditional formatting, data validation and the
 * workbook's defined names, and for a CSV, which
 * keeps a structure only as its SMILES, its structures (for an SD file, those of more than one
 * column: it keeps the others only as SMILES). (Not its formatting: opening a CSV itself formats its
 * dates and percentages, which the file keeps as they show; see formattedByHand.)
 */
function valuesFileLosses(sheet: Sheet, ext: string): string[] {
  const out: string[] = [];
  let formulas = false, structures = false;
  // (an SD file keeps one column's structures as its records' molfiles: those of any other column
  // only as their SMILES)
  const structureCols = new Set<number>();
  for (const [k, c] of sheet.cells) {
    if (c.input?.startsWith('=') || c.array) formulas = true;
    if (ext === CSV.extension && c.structure) structures = true;
    if (c.structure) { structureCols.add(colOf(k)); if (structureCols.size > 1) structures = true; }
    if (formulas && structures) break;
  }
  if (formulas) out.push('formulas');
  if (sheet.colDefs.size) out.push('property columns');
  if (sheet.charts.length || sheet.sparklines.length) out.push('charts');
  if (structures) out.push(ext === CSV.extension ? 'structures' : 'the structures outside the structure column');
  if (sheet.objects.length) out.push('pictures and shapes');
  if (sheet.notes.size) out.push('notes and comments');
  if (sheet.merges.length) out.push('merged cells');
  if (sheet.tables.length) out.push('tables');
  if (sheet.pivots.length) out.push('PivotTables');
  if (sheet.condFormats.length) out.push('conditional formatting');
  if (sheet.validations.length) out.push('data validation');
  if (ext !== CSV.extension && sdfLeavesText(sheet)) out.push('the text above or below the table');
  // (one a program hid from the Name Manager isn't the person's)
  if (sheet.wb.names.some((n) => !n.hidden)) out.push('defined names');
  return out;
}

/** Whether a CSV or SD file (`ext`) of a sheet would leave out something it holds (valuesFileLosses). A file of another kind keeps it all, and isn't looked at. */
export function valuesFileLoses(sheet: Sheet, ext: string): boolean {
  return VALUES_FILES.has(ext) && valuesFileLosses(sheet, ext).length > 0;
}

/** CSV and SD files, which keep one sheet's values (and an SD file its structures) and nothing else. */
const VALUES_FILES = new Set(['csv', 'sdf', 'sd']);

/** How many cells, rows and columns of each sheet have each look (formatsOf). */
type Formats = Map<string, number>;

/** The formatting a workbook read from a CSV or SD file came with, or was last saved to one with, to tell formatting added by hand from it. */
const formatsRead = new WeakMap<Workbook, { formats: Formats; ext: string }>();

/** The look opening an SD file gives its header row (bold, a thin line below): never added by hand, wherever the row's cells have moved. */
function isRecordHeader(st: CellStyle): boolean {
  const { bold, borders, ...rest } = st;
  delete rest.numFmt;
  const b = borders?.bottom;
  return bold === true && b?.style === 'thin' && !b.color && Object.keys(borders!).length === 1 && !Object.keys(rest).length;
}

/**
 * The formatting of every sheet of a workbook, to compare: how many cells (rows, columns) have each
 * look, not where they are, since inserting, deleting and sorting move them. Number formats are left
 * out: the file keeps each value as it shows (12%, a date, 5 mL, 1.50), and typing gives a cell
 * the format of what was typed. For an SD file (`ext`), so is the look of the header row, the
 * first row with a cell of it, which opening the file gives again.
 */
function formatsOf(book: Workbook, ext: string): Formats {
  const out: Formats = new Map();
  for (const s of book.sheets) {
    const add = (kind: string, st: CellStyle | undefined, n = 1) => {
      if (!st) return;
      const rest: CellStyle = { ...st };
      delete rest.numFmt;
      if (!Object.keys(rest).length) return;
      const k = `${s.uid} ${kind} ${JSON.stringify(rest)}`;
      out.set(k, (out.get(k) ?? 0) + n);
    };
    const heads = new Set<number>();
    let head = Infinity;
    if (ext !== CSV.extension) for (const [k, c] of s.cells) if (c.style && isRecordHeader(c.style)) { heads.add(k); head = Math.min(head, rowOf(k)); }
    for (const [k, c] of s.cells) if (!heads.has(k) || rowOf(k) !== head) add('cell', c.style);
    for (const st of s.rowStyles.values()) add('row', st);
    for (const st of s.colStyles.values()) add('col', st);
    for (const { range: R, style } of s.rangeStyles) add('cell', style, (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1));
  }
  return out;
}

/**
 * Whether the sheets of a workbook have formatting a CSV or SD file would leave out: bold, fills or
 * borders (not number formats: see formatsOf) other than what opening such a file gave them (an SD
 * file's header row) or it was last saved to one with. All of it counts for a workbook that was
 * never either.
 */
export function formattedByHand(book: Workbook, ext = formatsRead.get(book)?.ext ?? CSV.extension): boolean {
  const read = formatsRead.get(book)?.formats;
  for (const [look, n] of formatsOf(book, ext)) if (n > (read?.get(look) ?? 0)) return true;
  return false;
}

/**
 * What saving `book` as a CSV or SD file (`ext`) would leave out, in a few words ('' for nothing):
 * its other sheets, what valuesFileLosses lists, and formatting added by hand.
 */
export function valuesFileLeavesOut(book: Workbook, ext: string): string {
  const out: string[] = [];
  const others = book.sheets.length - 1;
  if (others > 0) out.push(others === 1 ? 'the other sheet' : `the other ${others} sheets`);
  pushAll(out, valuesFileLosses(book.sheet, ext));
  if (formattedByHand(book, ext)) out.push('formatting');
  return out.length > 1 ? `${out.slice(0, -1).join(', ')} and ${out[out.length - 1]}` : out.join('');
}

/** What each chemistry format is called in messages. */
const FORMAT_NAMES: Record<ChemFormat, string> = { mol: 'molfile', sdf: 'SD file', rxn: 'RXN file', mrv: 'Marvin document', ket: 'Ketcher file', cml: 'CML file', cdjson: 'ChemDoodle JSON file' };

/**
 * A drawing in another program's chemistry format. These keep structures (and some of them
 * arrows, + signs and text: exchangeKeeps): what they can't hold is said, not stopped.
 */
/** A copy of a drawing to write a file from: nothing done in the app while the file is written changes it. */
function frozenCopy(d: Doc): Doc {
  const c = new Doc();
  c.style = { ...d.style };
  c.background = d.background;
  c.page = d.page ? { ...d.page } : null;
  c.guides = d.guides;
  c.source = d.source;
  c.kept = d.kept.slice();
  c.textStyles = d.textStyles;
  c.restoreContents(d.contents());
  // (the window's labels as they are now; any other slide's copy has its own worked out: off-screen-stereo.ts)
  carryStereo(c, d.stereo);
  return c;
}

/**
 * What a chemistry exchange file keeps of a drawing, for the save message. CML is written with its
 * molecules and the first reaction step only (no text boxes, arrows or + signs: writeCmlFile); Marvin
 * and Ketcher files write their straight arrows, + signs and text.
 */
export function exchangeKeeps(type: FileType): string {
  return type === MOL || type === SDF ? 'structures only' : type === RXN ? 'the first reaction step only' : type === CDJSON ? 'structures and arrows only'
    : type === CML ? 'structures and the first reaction step only' : 'structures, straight arrows and text only';
}

function exchangeFile(doc: Doc, type: FileType, name: string, v3000 = false): { data: string; type: FileType; note: string; notes?: string[]; unknown: string[] } {
  const stem = name.replace(/\.[^.]+$/, '');
  const got = type === MOL ? writeMolFile(doc, stem, { v3000 }) : type === SDF ? writeSdfFile(doc, { v3000 }) : type === RXN ? writeRxnFile(doc, stem, { v3000 })
    : type === MRV ? writeMrvFile(doc) : type === KET ? writeKetFile(doc) : type === CML ? writeCmlFile(doc) : writeChemDoodleJson(doc);
  const kept = exchangeKeeps(type);
  const unknown = got.unknown.length ? `; labels kept as text, not read as chemistry: ${got.unknown.join(', ')}` : '';
  return { data: got.text, type, note: saveNoteWith(` (${kept}: save as .cdxml to keep everything${unknown})`, got.notes ?? []), notes: got.notes, unknown: got.unknown };
}

/** Tabs already told, this session, how their structures look in Office (said once, not on every save). */
const officeNoted = new WeakSet<Tab>();

/** What the structures in a Word or PowerPoint file are outside the app, said the first time a tab is saved. */
function officeNote(tab: Tab, program: 'Word' | 'PowerPoint'): string {
  if (officeNoted.has(tab)) return '';
  officeNoted.add(tab);
  return `In ${program} the structures are pictures (their SMILES are in the alt text); open the file here to edit them, or copy them from here into ChemDraw.`;
}

/** Whether a document's text (or its headers and footers) holds a structure: a drawing with atoms (not only shapes, a diagram or a table). */
export function hasStructures(t: DocText): boolean {
  for (const id of usedObjects(t)) {
    const o = t.objects[id];
    if (o?.kind === 'drawing' && o.contents.atoms.length) return true;
  }
  return false;
}

/** What a new, unsaved file of each kind is called ("Canvas 1"). */
export const MODE_NAMES: Record<Mode, string> = { drawing: 'Canvas', slides: 'Presentation', sheet: 'Spreadsheet', document: 'Document', design: 'Design', si: 'SI Project' };

/** Is this the name a new tab was given (not a file's own)? */
export const isNewName = (name: string): boolean => /^(Canvas|Presentation|Spreadsheet|Document|Design|Drawing|Slides|Sheet) \d+\.[a-z]+$/.test(name) || /^Untitled/.test(name);

/** "1 atom", "2 atoms": a count and its noun, singular or plural (`grouped`: "1,234 atoms", in the computer's way of writing numbers). */
export const counted = (n: number, noun: string, grouped = false): string => `${grouped ? n.toLocaleString() : n} ${noun}${n === 1 ? '' : 's'}`;
/** What an opened drawing holds, as the message after Open says it. */
export const drawingCounts = (s: { atoms: number; bonds: number; captions: number; arrows: number }): string =>
  [counted(s.atoms, 'atom'), counted(s.bonds, 'bond'), counted(s.captions, 'caption'), counted(s.arrows, 'arrow')].join(', ');

/** A save under way: whether it has begun to write (`to`: where), and what to call once the file is taking too long. */
interface Going { on: boolean; /** Which save it is, in the order they were asked for. */ turn: number; slow: (to: FileRef) => void; to?: FileRef; /** It took too long, and the person was told. */ late?: boolean }

/** Said of a save that has not ended: a drive that stopped answering may keep it for ever. */
const stillSavingNote = (name: string): string => `${name} is still being saved. If the drive it is on has stopped answering, File ▸ Save As keeps your work somewhere else.`;

/** A save stopped because the drawing area holds a structure being drawn, not the tab's drawing (said by writeOnce). */
class LentNow extends Error {
  constructor() { super('A structure is being drawn in its place.'); }
}

/** Whether a note's first word is written with its first letter in lower case on purpose, as a name is: "pH", "mRNA", "n-butyl", "cis-2-butene" (a word like "atom-atom" is not). */
function startsOnPurpose(note: string): boolean {
  const word = note.split(/\s/)[0];
  // (a capital or digit after the first letter, or a hyphen after a one-character or stereo prefix)
  if (/^[a-z][A-Za-z]*[A-Z0-9]/.test(word)) return true;
  return /^(?:[a-z]|cis|trans|sec|tert|iso|neo|syn|anti|endo|exo)-/.test(word);
}

/**
 * A save's own note (empty, or in brackets after the file name) with what the writers said after it, as sentences
 * with one period each and a space between: "Saved Paper.docx. A picture…", "Saved Paper.rtf (as RTF: …). A picture…".
 */
export function saveNoteWith(base: string, notes: string[]): string {
  // (each starts a sentence, so a writer's note that starts in lower case, "written as V3000…", is capitalized)
  const said = notes.map((n) => n.trim()).filter(Boolean).map((n) => (/[.!?]$/.test(n) ? n : `${n}.`)).map((n) => (startsOnPurpose(n) ? n : n[0].toUpperCase() + n.slice(1)));
  if (!said.length) return base;
  return `${/[.!?]$/.test(base) ? base : `${base}.`} ${said.join(' ')}`;
}

/** The notes of what a save could not keep, pictures and PivotTables, among its notes (each once, the left-out one beside a gray-box one), as a field of the save's result. */
export function pictureNoteOf(notes: string[]): { pictureNote?: string } {
  const n = [...new Set(notes.filter((x) => isPictureNote(x) || isPivotLostNote(x)))].join(' ');
  return n ? { pictureNote: n } : {};
}

/** Names of Office files (Open XML) whose readers say a file has a password themselves: a compound file under one of them goes to the reader. */
const PASSWORD_SAID_BY_READER = ['docx', 'docm', 'dotx', 'dotm', 'xlsx', 'xlsm', 'pptx', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm'];

/** `slides` (the wait for a presentation's slides), and the labels of what is drawn on its master and layouts, which show on them. */
export async function masterLabelsReady(deck: Deck, slides: Promise<boolean>, atMost?: number): Promise<boolean> {
  const m = deck.master;
  const drawn = [m.items, ...(m.layouts ?? []).map((l) => l.items)].filter((c): c is Contents => !!c);
  const got = await Promise.all([slides, stereoReadyFor(drawn, m.drawing, atMost)]);
  return got.every((x) => x);
}

export class Workspace {
  tabs: Tab[] = [];
  active!: Tab;
  /**
   * Split screen: the two tabs side by side (View ▸ Close Split ends it). It shows while either of
   * them is the tab showing; another tab shows on its own, and going back to either brings the split back.
   */
  split: SplitPair<Tab> | null = null;
  /**
   * Split screen of a drawing beside a document or sheet: the drawing tab whose drawing is in the app's
   * document while the document or sheet shows (they don't use it), so both can be worked on side by side.
   */
  pane: Tab | null = null;
  /**
   * While a structure for a cell or figure is drawn in the app's document: the split screen's drawing
   * it took the place of (saved, AutoSaved and kept for recovery from here, untouched by the edit).
   */
  aside: Doc | null = null;
  /** The workspace file last saved or opened, so File > Workspace > Save Workspace saves there again. */
  workspacePath: string | null = null;
  /** The workspace file opened last with some of what it lists not opened: not written back to, and Save Workspace offers another name. */
  private partWorkspace: string | null = null;
  /** The name Save Workspace As offers: the workspace's own, or, when not all its files opened, a copy's, so accepting it never writes over the full list. */
  get workspaceNameOffered(): string {
    const p = this.workspacePath ?? this.partWorkspace;
    if (!p) return `Workspace.${WORKSPACE.extension}`;
    const name = baseName(p);
    return this.workspacePath ? name : `${name.replace(/\.[^.]*$/, '')} (copy).${WORKSPACE.extension}`;
  }
  /** While a workspace saves or opens: its files don't each go on the recent list (the workspace does). */
  private quiet = false;
  /** Tabs a command still working will come back to (File > Import > Import Structures from PDF): never replaced by a new tab. */
  private held: Tab[] = [];
  private nextId = 1;

  constructor(public host: Doc, private hooks: WorkspaceHooks) {
    const t = this.newTab('drawing', this.untitled('drawing'));
    this.tabs.push(t);
    this.active = t;
    t.seen = host.version;
  }

  private makeTab(mode: Mode, name: string, ref: FileRef = { kind: 'none' }): Tab {
    return { id: this.nextId++, mode, name, ref, stash: new Doc(), deck: null, book: null, document: null, si: null, view: null, sheetState: null, dirty: false, seen: 0, savedEdits: 0, windowOf: null,
      stamp: null, autoSave: null, changes: 0, savedAt: 0, savedHow: null };
  }

  /** A tab made by New (see Tab.fresh). */
  private newTab(mode: Mode, name: string): Tab {
    const t = this.makeTab(mode, name);
    t.fresh = true;
    return t;
  }

  /** "Canvas 1", "Presentation 2", "Design 1"… with the right extension, not already used by an open tab. */
  private untitled(mode: Mode, going?: Tab): string {
    const ext = SAVE_TYPES[mode][0].extension;
    for (let n = 1; ; n++) {
      const name = `${MODE_NAMES[mode]} ${n}.${ext}`;
      if (!this.tabs.some((t) => t !== going && t.name === name)) return name;
    }
  }

  // ---------------------------------------------------------------- switching

  /** Show another tab. */
  activate(tab: Tab, opened = false): void {
    // (one closed meanwhile, as while files were opened: its work would be counted nowhere)
    if (!this.tabs.includes(tab)) return;
    // a canvas live beside a document or sheet: the document or sheet shows, with the canvas beside having the keys
    const beside = this.besideOf(tab);
    if (!opened && tab.mode === 'drawing' && beside && bothLive(tab.mode, beside.mode) && this.tabs.includes(beside)) {
      if (beside !== this.active) this.activate(beside);
      if (this.pane === tab) this.hooks.besideKeys?.(tab);
      return;
    }
    if (tab === this.active && !opened) return;
    if (tab !== this.active) {
      this.putAway(this.active);
      this.active = tab;
      if (tab.deck) tab.deck.attach();
      else this.host.swap(tab.stash);
      tab.seen = this.host.version;
      this.paneIn();
    }
    this.hooks.enter(tab, opened);
    this.hooks.changed();
  }

  private putAway(tab: Tab): void {
    const before = this.host.version;
    this.hooks.leave(tab);
    // (a step still open ends in this tab, and counts as its change)
    this.host.commit();
    // (leaving commits the cell or text being typed, which can be the first change to a new
    // workbook, document, deck or drawing: counted now, so opening a file doesn't drop it as
    // untouched. A drawing is counted only when leaving changed it, and a new one only when
    // something is in it now: a caption left empty is no change.)
    if (tab.mode === 'drawing' ? this.host.version !== before && !(tab.fresh && this.hostBlank()) : tab.fresh && !tab.dirty) this.noteChange(tab);
    this.paneOut();
    if (tab.deck) tab.deck.detach();
    else this.host.swap(tab.stash);
  }

  /** A document's or sheet's split-screen drawing comes into the app's document. */
  private paneIn(): void {
    const t = this.active, p = besideIn(this.split, t);
    if (this.pane || !p || !bothLive(t.mode, p.mode) || t.mode === 'drawing') return;
    if (!this.tabs.includes(p)) { this.split = null; return; }
    this.host.swap(p.stash);
    p.seen = this.host.version;
    this.pane = p;
  }

  private paneOut(): void {
    const p = this.pane;
    if (!p) return;
    this.hooks.paneLeave?.(p);
    this.host.commit();
    this.noteChange(p);
    this.host.swap(p.stash);
    this.pane = null;
  }

  /**
   * A structure for a figure or cell is being drawn in the app's document while this tab is the
   * split screen's canvas beside the document or sheet showing (its drawing waits aside until Done
   * or Cancel), or is the tab the structure goes into: it can't be replaced (reloaded from disk, or
   * an AutoSave version restored) meanwhile.
   */
  drawnOver(t: Tab): boolean {
    if (this.aside && this.pane === t) return true;
    // (or for the tab showing, the document it is a window of, or a window of it: Done puts the
    // structure into that document, which a reload would drop)
    if (!this.hooks.drawingStructure?.()) return false;
    const a = this.active;
    return t === a || this.mainOf(a) === this.mainOf(t);
  }

  /**
   * A cell of this tab's workbook is being typed in, in the tab showing (this one, or another window
   * of it): it can't be replaced (reloaded from disk, or a version restored) meanwhile. Leaving the
   * tab would put half-typed text into the workbook, or have a data validation alert ask about it
   * once the workbook it belongs to is gone.
   */
  typingOver(t: Tab): boolean {
    return this.mainOf(this.active) === this.mainOf(t) && !!this.hooks.typingCell?.(this.active);
  }

  /** The tab beside this one in the split screen (null when it is in none). */
  besideOf(t: Tab): Tab | null {
    return besideIn(this.split, t);
  }

  /** Split screen: these two tabs side by side, or none (null). Doesn't change the tab showing. */
  setSplit(pair: SplitPair<Tab> | null): void {
    if (pair && (pair.left === pair.right || !this.tabs.includes(pair.left) || !this.tabs.includes(pair.right))) pair = null;
    this.paneOut();
    this.split = pair;
    // the two tabs side by side in the tab row too, left then right, where the first of them was (maintainer, 2026-11-26)
    if (pair) {
      const at = Math.min(this.tabs.indexOf(pair.left), this.tabs.indexOf(pair.right));
      for (const t of [pair.left, pair.right]) this.tabs.splice(this.tabs.indexOf(t), 1);
      this.tabs.splice(at, 0, pair.left, pair.right);
    }
    this.paneIn();
    this.hooks.changed();
  }

  /** Open files without each going on File ▸ Recent (reopening the tabs that were open before an update). */
  async quietly<T>(f: () => Promise<T>): Promise<T> {
    const was = this.quiet;
    this.quiet = true;
    try { return await f(); } finally { this.quiet = was; }
  }

  /** Show the tab showing again as if coming back to it (its kept zoom and scroll), after the restart reopened it. */
  reshow(): void {
    this.hooks.enter(this.active, false);
    this.hooks.changed();
  }

  /** The tab after (or before) the one showing, round the end. */
  cycle(step: 1 | -1): void {
    const n = this.tabs.length;
    if (n < 2) return;
    const i = this.tabs.indexOf(this.active);
    for (let k = 1; k < n; k++) {
      const t = this.tabs[(((i + step * k) % n) + n) % n];
      // a canvas live beside the tab showing would only show that tab again: on past it
      const beside = this.besideOf(t);
      if (t.mode === 'drawing' && beside === this.active && bothLive(t.mode, beside.mode)) continue;
      this.activate(t);
      return;
    }
  }

  /** Call after anything changes, to keep the unsaved marks right. */
  noteChange(tab?: Tab): void {
    const t = tab ?? this.active;
    let dirty = t.dirty;
    // an SI project file has changes not saved to it (a folder saves each change as it is made)
    if (t.mode === 'si') dirty = this.hooks.si?.dirty(t) ?? false;
    else if (t.deck) dirty = t.deck.edits !== t.savedEdits;
    else if (t.mode === 'sheet') dirty = t.book!.edits !== this.mainOf(t).savedEdits;
    else if (t.mode === 'document') dirty = t.document!.edits !== this.mainOf(t).savedEdits;
    else if (this.isLive(t) && this.host.version !== t.seen) {
      t.seen = this.host.version;
      t.changes++;
      dirty = true;
    }
    if (dirty !== t.dirty) {
      t.dirty = dirty;
      if (t.document || t.book) {
        // the other windows of the document (or workbook), and the tab owning its file
        const main = this.mainOf(t);
        main.dirty = dirty;
        this.syncWindows(main);
      }
      this.hooks.changed();
    }
    const p = this.pane;
    // a cell's or figure's structure is being drawn in its place: that isn't a change to the drawing
    if (p && !this.aside && this.host.version !== p.seen) {
      p.seen = this.host.version;
      p.changes++;
      if (!p.dirty) { p.dirty = true; this.hooks.changed(); }
    }
  }

  /** Put uncommitted typing in `tab` (or another window of it, or a split-screen canvas) into its document, so a snapshot or check sees it. */
  flushTab(tab: Tab): void {
    if (!this.tabs.includes(tab) || this.drawnOver(tab)) return;
    const main = this.mainOf(tab);
    if (this.mainOf(this.active) === main) {
      this.hooks.leave(this.active);
      this.noteChange(this.active);
      if (this.active !== main) this.noteChange(main);
      this.hooks.enter(this.active, false);
    }
    if (main === this.pane && main !== this.active) {
      this.hooks.paneLeave?.(main);
      this.noteChange(main);
    }
  }

  /**
   * The app's drawing was lent to something that isn't the tab's (the Knowledge Base's search
   * structure, drawn with the drawing tools) and is back: what was drawn meanwhile wasn't a change.
   */
  forgetLentChanges(tab: Tab, before: { dirty: boolean; changes: number }): void {
    tab.seen = this.host.version;
    tab.changes = before.changes;
    if (tab.dirty !== before.dirty) { tab.dirty = before.dirty; this.hooks.changed(); }
  }

  /**
   * Something a drawing's file keeps outside its undo history changed (its guides): the tab has
   * unsaved changes, and AutoSave and recovery copies have something new.
   */
  noteKeptChange(tab: Tab = this.active): void {
    if (tab.mode !== 'drawing') return;
    tab.changes++;
    if (!tab.dirty) { tab.dirty = true; this.hooks.changed(); }
  }

  // ---------------------------------------------------------------- windows of a document

  /** The tabs that own their files (not the extra windows of a document): saved, AutoSaved, kept for recovery. */
  get fileTabs(): Tab[] {
    // (an SI project is a folder saved as it changes: no copies or AutoSave; Save Workspace lists its file)
    return this.tabs.filter((t) => !t.windowOf && t.mode !== 'si');
  }

  /** The tab that owns the file a tab shows. */
  mainOf(t: Tab): Tab {
    return t.windowOf ?? t;
  }

  /** What a tab's windows share: its document or workbook. */
  private shared(t: Tab): object | null {
    return t.document ?? t.book;
  }

  /** As Word and Excel name the windows of a file: "Report.docx:1", "Report.docx:2"; just the name with one window. */
  label(t: Tab): string {
    const doc = this.shared(t);
    if (!doc) return t.name;
    const all = this.tabs.filter((x) => this.shared(x) === doc);
    return all.length > 1 ? `${this.mainOf(t).name}:${all.indexOf(t) + 1}` : t.name;
  }

  /**
   * View > Document > New Window: the document (or workbook) showing in another tab too, each with its own view and
   * place in the text. Typing in either shows in both; Save in either saves the one file.
   */
  newWindow(of?: Tab): Tab | null {
    // (`of`: a window of that tab's document, made behind the tab showing, as the tabs reopened
    // after an update are; else of the tab showing, and shown)
    const from = of ?? this.active;
    const doc = this.shared(from);
    if (!doc) return null;
    const main = this.mainOf(from);
    const t = this.makeTab(from.document ? 'document' : 'sheet', main.name, main.ref);
    t.document = from.document;
    t.book = from.book;
    t.windowOf = main;
    t.dirty = main.dirty;
    t.savedEdits = main.savedEdits;
    // after the last window of this document
    const last = Math.max(...this.tabs.map((x, i) => (this.shared(x) === doc ? i : -1)));
    this.tabs.splice(last + 1, 0, t);
    if (!of) this.activate(t, true);
    else this.hooks.changed();
    return t;
  }

  /** After a save (or a change): every window of the document shows what its file's tab shows. */
  syncWindows(main: Tab): void {
    for (const w of this.tabs) {
      if (w.windowOf !== main) continue;
      w.dirty = main.dirty;
      w.savedEdits = main.savedEdits;
      w.ref = main.ref;
      w.name = main.name;
    }
  }

  /** The tab, or once it is closed, the window that has taken over what it held (that window's own, and so on). */
  heirOf(tab: Tab): Tab {
    for (let h = this.heirs.get(tab); h && !this.tabs.includes(tab); h = this.heirs.get(tab)) tab = h;
    return tab;
  }

  /** The tab a save of `tab` was for: the window that took over its file while it was written (handOver), which then has the file as this save left it. */
  private savedFor(tab: Tab, was: FileRef): Tab {
    const heir = this.heirOf(tab);
    if (heir === tab || !(heir.ref === was || sameRef(heir.ref, was) || sameRef(heir.ref, tab.ref))) return tab;
    Object.assign(heir, { ref: tab.ref, name: tab.name, stamp: tab.stamp, stampUnknown: tab.stampUnknown, savedAt: tab.savedAt, savedHow: tab.savedHow, savedEdits: tab.savedEdits, dirty: tab.dirty });
    delete heir.wordInside;
    return heir;
  }

  /** The tab owning a file is closing while other windows of its document are open: the next window takes over the file. */
  private handOver(main: Tab): Tab | null {
    const next = this.tabs.find((w) => w.windowOf === main);
    if (!next) return null;
    next.windowOf = null;
    Object.assign(next, { ref: main.ref, name: main.name, stamp: main.stamp, stampUnknown: main.stampUnknown, autoSave: main.autoSave, savedAt: main.savedAt, savedHow: main.savedHow, savedEdits: main.savedEdits, dirty: main.dirty });
    if (main.wordInside) next.wordInside = true;
    const last = this.lastSaved.get(main);
    if (last) this.lastSaved.set(next, last);
    for (const w of this.tabs) if (w.windowOf === main) w.windowOf = next;
    // (a save of the file not over yet, on a drive that stopped answering: this window's saves wait for it too, or its older contents could land last)
    const under = this.writing.get(main);
    if (under) this.waitFor(next, under);
    return next;
  }

  /** The tab's next save, and closing it, wait for `save`, one still going on. */
  private waitFor(tab: Tab, save: Promise<unknown>): void {
    this.writing.set(tab, save);
    const over = () => { if (this.writing.get(tab) === save) this.writing.delete(tab); };
    save.then(over, over);
  }

  // ---------------------------------------------------------------- new and open

  newDrawing(): Tab {
    const t = this.newTab('drawing', this.untitled('drawing'));
    const st = this.hooks.newStyle?.('drawing');
    if (st) t.stash.style = { ...st };
    t.stash.page = this.hooks.newPage?.() ?? null;
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    t.seen = this.host.version;
    return t;
  }

  /** Move a tab to another place in the tab strip (dragged there). */
  moveTab(t: Tab, to: number): void {
    const from = this.tabs.indexOf(t);
    if (from < 0) return;
    to = Math.max(0, Math.min(this.tabs.length - 1, to));
    if (to === from) return;
    this.tabs.splice(from, 1);
    this.tabs.splice(to, 0, t);
    this.hooks.changed();
  }

  /** A new drawing tab beside the one showing, without showing it. */
  addDrawing(): Tab {
    const t = this.newTab('drawing', this.untitled('drawing'));
    const st = this.hooks.newStyle?.('drawing');
    if (st) t.stash.style = { ...st };
    t.stash.page = this.hooks.newPage?.() ?? null;
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.hooks.changed();
    return t;
  }

  /** New slides, in place of an untouched new drawing (as when the app has just started). */
  newSlides(): Tab {
    const spare = this.active.mode === 'drawing' ? this.spare() : null;
    const t = this.newTab('slides', this.untitled('slides'));
    t.deck = Deck.blank(this.host);
    const m = this.hooks.newMaster?.(t.deck.master);
    if (m) t.deck.useMaster(m);
    const st = this.hooks.newStyle?.('slides');
    if (st) t.deck.useDrawingStyle(st);
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    if (spare) this.dropUntouched(spare);
    return t;
  }

  /** A new design (Design mode) of a size, in place of an untouched new drawing. */
  newDesign(size: SlideSize, fill?: (doc: Doc) => void): Tab {
    const spare = this.active.mode === 'drawing' ? this.spare() : null;
    const t = this.newTab('design', this.untitled('design'));
    t.deck = Deck.design(this.host, size, fill);
    const st = this.hooks.newStyle?.('design');
    if (st) t.deck.useDrawingStyle(st);
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    if (spare) this.dropUntouched(spare);
    return t;
  }

  /**
   * New sheet (empty, or `book`), in place of an untouched new drawing; or, with `instead` (the
   * blank sheet a template was picked over), in its place and with its name while it is untouched.
   */
  newSheet(book?: Workbook, instead?: Tab): Tab {
    const spare = instead ? this.spare(instead) : this.active.mode === 'drawing' ? this.spare() : null;
    const t = this.newTab('sheet', instead && spare ? spare.name : this.untitled('sheet'));
    t.book = book ?? new Workbook();
    const st = this.hooks.newStyle?.('sheet');
    if (st) t.book.drawingStyle = { ...st };
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    if (spare) this.dropUntouched(spare);
    return t;
  }

  /**
   * New document (empty, or `doc`), in place of an untouched new drawing; or, with `instead` (the
   * blank document a template was picked over), in its place and with its name while it is untouched.
   */
  newDocument(doc?: DocText, instead?: Tab): Tab {
    const spare = instead ? this.spare(instead) : this.active.mode === 'drawing' ? this.spare() : null;
    const t = this.newTab('document', instead && spare ? spare.name : this.untitled('document'));
    const st = this.hooks.newStyle?.('document');
    // (Design > Set as Default: the look new documents start with)
    const design = doc ? null : newDocDesign();
    const start = doc ?? (st || design ? applyDesign(newDocument(), design) : undefined);
    t.document = new DocFile(start && st ? { ...start, drawingStyle: { ...st } } : start);
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    if (spare) this.dropUntouched(spare);
    return t;
  }

  /**
   * A tab for an SI project (a Chem SI Assistant folder), opened already. One open already shows
   * instead. `behind`: it goes behind the tab showing without coming to the front, as the tabs
   * reopened after an update and a workspace's files do.
   */
  openSi(project: SiProject, o: { behind?: boolean } = {}): Tab {
    const there = this.tabs.find((t) => t.si && t.si.key === project.key);
    if (there) { if (!o.behind) this.activate(there); return there; }
    const t = this.makeTab('si', project.title);
    t.si = project;
    if (o.behind) {
      this.place(t, { behind: true });
      this.hooks.changed();
      return t;
    }
    const spare = this.active.mode === 'drawing' ? this.spare() : null;
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    if (spare) this.dropUntouched(spare);
    return t;
  }

  /** A document made here (Review > Compare's result) in a new tab, unsaved, named `name` (a .docx name not already open). */
  showDocument(doc: DocText, name: string): Tab {
    const base = name.replace(/\.docx$/i, '');
    let file = `${base}.docx`;
    for (let n = 2; this.tabs.some((t) => t.name === file); n++) file = `${base} ${n}.docx`;
    const spare = this.spare();
    const t = this.makeTab('document', file);
    t.document = new DocFile(doc);
    t.savedEdits = -1;
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    this.activate(t, true);
    if (spare) this.dropUntouched(spare);
    this.noteChange();
    return t;
  }

  /** File > Open: drawings, slide decks, sheets and documents. */
  async open(): Promise<void> {
    let f;
    try {
      f = await openBytesDialog('Canvases, presentations, spreadsheets and documents', [CDXML, CDX, CDS, PPTX, XLSX, XLSM, DOCX, RTF, ODT, CSV, SDF, MOL, RXN, MRV, KET, CML, CDJSON, ...(this.hooks.si ? [CHEMSI] : [])], ['sd', 'mdl', ...PICTURE_OPEN_ONLY, ...SLIDES_OPEN_ONLY, ...SHEET_OPEN_ONLY, ...DOC_OPEN_ONLY, ...TABLE_TEXT_EXTENSIONS, ...(this.hooks.si?.openBytes ? ['zip'] : [])], this.pathOnly());
    } catch (e) {
      await showError('Could not open the file: ' + String(e));
      return;
    }
    if (f) await this.openBytes(f.bytes, f.name, f.ref, f.name, f.stamp);
  }

  /** Files opened by where they are and never read whole first: SI project files, when SI projects open here. */
  private pathOnly(): string[] {
    return this.hooks.si ? [CHEMSI.extension] : [];
  }

  /** Whether a file of this name opens by where it is, without being read here (an SI project file). */
  opensByPath(name: string): boolean {
    return this.pathOnly().includes(extensionOf(name));
  }

  /**
   * Open a file by where it is on disk (the desktop app: a file dropped on the window), as File ▸
   * Open does: Save writes back to it, it goes in Recent Files, and opened again it goes to its tab.
   * A file open already is not read again. Throws when it can't be read.
   */
  async openPath(path: string): Promise<boolean> {
    const name = baseName(path);
    if (this.tabs.some((t) => t.ref.kind === 'path' && samePath(t.ref.path, path))) return this.openBytes(new Uint8Array(0), name, { kind: 'path', path });
    const own = await this.openedAs(path, []);
    if (own !== null) return this.openBytes(new Uint8Array(0), baseName(own), { kind: 'path', path: own });
    const f = await readOpenedPath(path, this.pathOnly());
    return this.openBytes(f.bytes, f.name, f.ref, f.name, f.stamp);
  }

  /** Files on disk being opened now (their tabs come once the file is read), by path. */
  private opening = new Map<string, Promise<boolean>>();

  /**
   * Open a file's contents (picked, dropped, or given) in a tab of its own. The same file opened
   * again while it is still being read (a sheet, a document, a 3-D molfile the engine lays out)
   * waits for that and goes to its tab, so one file never gets two tabs.
   */
  async openBytes(bytes: Uint8Array, name: string, ref: FileRef = { kind: 'none' }, file = name, stamp?: FileStamp | null, o: { behind?: boolean; into?: Tab[]; listedBy?: Listing } = {}): Promise<boolean> {
    // (`behind`: the tab opened goes behind the tab showing without coming to the front, as the
    // tabs reopened after an update do, so none is drawn, recalculated or analyzed until it shows)
    const at = (): OpenAt => ({ behind: !!o.behind, into: o.into, listedBy: o.listedBy });
    // (a workspace or an SI project opens others, and makes no tab of its own: not held)
    const ext = extensionOf(file);
    if (ref.kind === 'handle' && ext !== WORKSPACE.extension) {
      const open = async (s: SavedSince | null, handles?: ReadonlySet<FileHandle>) => {
        const how: OpenAt = { ...at(), handles }, had = new Set(this.tabs);
        const ok = await this.openBytesNow(s?.bytes ?? bytes, name, s?.unsaved ? { kind: 'none' } : ref, file, s ? s.stamp : stamp, how);
        // (what it held before is in no file now: closing it asks, and a recovery copy is made at once)
        const t = s?.unsaved && ok ? how.made ?? this.tabs.find((x) => x.mode === 'si' && !had.has(x) && x.ref.kind === 'none') : undefined;
        if (t && t.ref.kind === 'none') {
          if (t.mode === 'si') { this.hooks.si?.released?.(t); t.dirty = true; } else this.countUnsaved(t);
          this.hooks.changed();
          this.hooks.secure?.([t]);
        }
        return ok;
      };
      try {
        // (a project isn't held for an earlier opening, but its file may be being saved as any other)
        return await (ext === CHEMSI.extension || ext === 'zip' ? this.savedSince(ref.handle, bytes).then((s) => open(s)) : this.openHandle(ref.handle, bytes, open));
      } catch (e) {
        await showError(`Could not open ${name}: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
    }
    if (ref.kind !== 'path' || ext === WORKSPACE.extension || ext === CHEMSI.extension) return this.openBytesNow(bytes, name, ref, file, stamp, at());
    for (const [path, run] of this.opening) {
      if (!samePath(path, ref.path)) continue;
      // (waited for at most OPEN_WAIT_MS: an open that never ends doesn't hold every later one)
      return await within(run.then(() => {}, () => {}), OPEN_WAIT_MS) ? this.openBytes(bytes, name, ref, file, stamp, o) : this.openBytesNow(bytes, name, ref, file, stamp, at());
    }
    const earlier = [...this.opening];
    const run = this.openedAs(ref.path, earlier).then((path) => this.openBytesNow(bytes, name, path === null ? ref : { kind: 'path', path }, file, stamp, at()));
    this.opening.set(ref.path, run);
    try { return await run; } finally { if (this.opening.get(ref.path) === run) this.opening.delete(ref.path); }
  }

  /** Where the tab says it is that has a file open through another path, a link to it or to its folder (or the reverse); null when none has. Waits for the `earlier` openings of it. */
  async openedAs(path: string, earlier: readonly (readonly [string, Promise<boolean>])[] = []): Promise<string | null> {
    const tabs = () => this.tabs.flatMap((t) => (t.ref.kind === 'path' ? [t.ref.path] : [])), had = tabs();
    if (had.some((p) => samePath(p, path)) || (!had.length && !earlier.length)) return null;
    const others = [...had, ...earlier.map(([p]) => p)];
    const [to, ...real] = await Promise.all([path, ...others].map((p) => realPath(p)));
    if (to === null) return null;
    const same = others.filter((_, i) => real[i] !== null && samePath(real[i]!, to));
    for (const [p, run] of earlier) if (same.includes(p)) await within(run.then(() => {}, () => {}), OPEN_WAIT_MS);
    return tabs().find((t) => same.some((p) => samePath(p, t))) ?? null;
  }

  /** The browser's files being opened now (Chrome and Edge), in the order asked, each with when it is done and all the handles found to be its file (one set for all its openings). */
  private openingHandles: { handle: FileHandle; same: Set<FileHandle>; done: Promise<void> }[] = [];

  /**
   * `open` a browser's file once an earlier opening of the same one is done, so it finds that one's tab; and once every
   * save to it is (`savedSince`).
   */
  private async openHandle(handle: FileHandle, bytes: Uint8Array, open: (since: SavedSince | null, handles: ReadonlySet<FileHandle>) => Promise<boolean>): Promise<boolean> {
    const earlier = [...this.openingHandles];
    let finish = () => {};
    const me = { handle, same: new Set([handle]), done: new Promise<void>((r) => { finish = r; }) };
    this.openingHandles.push(me);
    try {
      for (const o of earlier) {
        if (!(await sameFile(o.handle, handle))) continue;
        if (o.same !== me.same) { for (const h of me.same) o.same.add(h); me.same = o.same; }
        await within(o.done, OPEN_WAIT_MS);
      }
      return await open(await this.savedSince(handle, bytes), me.same);
    } finally {
      finish();
      this.openingHandles.splice(this.openingHandles.indexOf(me), 1);
    }
  }

  /**
   * What a browser's file holds once the saves to it are done, when `bytes` may have been read during one: the browser
   * empties a file as it is chosen to be saved over, before it is written. Null when `bytes` are the file's as it stands.
   */
  private async savedSince(handle: FileHandle, bytes: Uint8Array): Promise<SavedSince | null> {
    let waited = false;
    const until = Date.now() + OPEN_WAIT_MS;
    for (let again = true; again;) {
      again = false;
      // (looked for again after each: a second save may have come meanwhile)
      for (const g of [...this.going]) {
        if (!(await sameFile(g.handle, handle))) continue;
        // (saved over by the tab that has it open already: opening it goes to that tab, however long the save takes)
        if (g.tab?.ref.kind === 'handle' && this.tabs.includes(g.tab) && await sameFile(g.tab.ref.handle, handle)) return null;
        waited = true;
        if (!(await within(g.over, until - Date.now()))) {
          if (bytes.length) return null;
          throw new Error('It is still being saved. Open it again once that is done.');
        }
        again = true;
        break;
      }
    }
    // (empty bytes: read just before a save that is over by now)
    if (!waited && bytes.length) return null;
    // (open already: opening it goes to its tab, whatever the file holds)
    for (const t of [...this.tabs]) if (t.ref.kind === 'handle' && await sameFile(t.ref.handle, handle)) return null;
    const file = await handle.getFile();
    const now = new Uint8Array(await file.arrayBuffer());
    // (a save that failed left the file empty: what it held before opens as a new file, not lost)
    if (!now.length && bytes.length) return { bytes, unsaved: true };
    return { bytes: now, stamp: { modified: file.lastModified, size: file.size } };
  }

  /** Whether a file on disk is another tab's own (not one of the windows of this tab's document). */
  private openElsewhere(tab: Tab, path: string): boolean {
    return this.tabs.some((t) => this.mainOf(t) !== this.mainOf(tab) && t.ref.kind === 'path' && samePath(t.ref.path, path));
  }

  /** openElsewhere, once an opening of the file under way has made its tab, and of a file that is another tab's by another name (a symbolic link, to it or to its folder): a save to a link writes the file it leads to. */
  private async openElsewhereNow(tab: Tab, path: string): Promise<boolean> {
    for (const [p, run] of [...this.opening]) if (samePath(p, path)) await within(run.then(() => {}, () => {}), OPEN_WAIT_MS);
    if (this.openElsewhere(tab, path)) return true;
    const others = this.tabs.flatMap((t) => (this.mainOf(t) !== this.mainOf(tab) && t.ref.kind === 'path' ? [t.ref.path] : []));
    if (!others.length) return false;
    // (none: a new file, or one that can't be told)
    const to = await realPath(path);
    const theirs = to === null ? [] : await Promise.all(others.map((p) => realPath(p)));
    return theirs.some((x) => x !== null && samePath(x, to!)) || this.openElsewhere(tab, path);
  }

  /**
   * A file chosen in the browser's Save window for something else (`but`: the tab saving to it): the tab
   * that has it open keeps its contents and no longer has a file, so it counts as unsaved. It can't be
   * refused there, as on the desktop: the window asks about replacing the file and clears it at once
   * (File System Access, showSaveFilePicker), before the app hears of it. Gives the tabs that lost their
   * file, to ask about once the save is over (askReplaced).
   */
  async releaseHandle(handle: FileHandle, but?: Tab): Promise<Tab[]> {
    const released = new Set<Tab>();
    for (const t of [...this.tabs]) {
      const main = this.mainOf(t);
      if (released.has(main) || (but && main === this.mainOf(but))) continue;
      const has = async (): Promise<boolean> => {
        // (asking takes a moment: a tab that has another file by the end of it is asked about again)
        // bounded: one step for each Save As of the tab done meanwhile
        for (;;) {
          const r = main.ref;
          if (r.kind !== 'handle' || !this.tabs.includes(main)) return false;
          const same = await sameFile(r.handle, handle);
          if (main.ref === r) return same && this.tabs.includes(main);
        }
      };
      if (!(await has())) continue;
      // (a save of it under way ends first, never after what is written now; a Save As may have moved it to another file)
      // (looked for again after asking whose file it is: AutoSave may have begun one meanwhile, to the file it had)
      const under = () => this.writing.get(main) ?? (main.mode === 'si' ? this.hooks.si?.saving?.(main) : null);
      let still: boolean;
      do {
        for (let w = under(); w; w = under()) if (!(await within(w.then(() => {}, () => {}), OPEN_WAIT_MS))) {
          if (released.size) this.hooks.secure?.([...released]);
          throw new Error(STILL_SAVED);
        }
        still = await has();
      } while (still && under());
      if (!still) continue;
      released.add(main);
      main.ref = { kind: 'none' };
      main.stamp = null;
      main.stampUnknown = false;
      if (main.mode === 'si') this.hooks.si?.released?.(main);
      else this.countUnsaved(main);
      main.dirty = true;
      this.syncWindows(main);
      this.hooks.changed();
    }
    // (what they hold is in memory only from here on: a recovery copy at once, as none is made while a question is open)
    if (released.size) this.hooks.secure?.([...released]);
    return [...released];
  }

  /** What a tab holds is not what its file has any more: unsaved until it is saved again. */
  private countUnsaved(tab: Tab): void {
    if (tab.deck || tab.book || tab.document) tab.savedEdits = -1; // (no count of edits)
    else tab.changes++;
    tab.dirty = true;
  }

  /** Files chosen in the browser's Save window that are still to be written, or being written, and the tab saving to each. */
  private going = new Set<{ handle: FileHandle; tab?: Tab; over: Promise<void>; end: () => void }>();

  /**
   * A file chosen in the browser's Save window is about to be written (`but`: by this tab): it is taken from
   * the tabs that have it (releaseHandle), after whatever was chosen to be written to it before this. `end`
   * is called when the save is over, whether or not it was written; then ask about `replaced`.
   */
  async takeHandle(handle: FileHandle, but?: Tab): Promise<{ replaced: Tab[]; end: () => void }> {
    const tab = but && this.mainOf(but);
    // (an earlier save of this same tab may be waiting for this one: its writes go one at a time anyway)
    const before = [...this.going].filter((g) => !tab || g.tab !== tab);
    let over!: () => void;
    const g = { handle, ...(tab ? { tab } : {}), over: new Promise<void>((r) => { over = r; }), end: () => { this.going.delete(g); over(); } };
    this.going.add(g);
    try {
      // (a tab has its new file only once it is written)
      for (const b of before) if (await sameFile(b.handle, handle) && !(await within(b.over, OPEN_WAIT_MS))) throw new Error(STILL_SAVED);
      return { replaced: await this.releaseHandle(handle, but), end: g.end };
    } catch (e) { g.end(); throw e; }
  }

  /** The open tabs, for something saved that is no tab's own file: an export, a picture (io/save-copy.ts). */
  readonly openFiles: OpenFiles = {
    take: async (ref) => {
      if (ref.kind === 'handle') {
        const { replaced, end } = await this.takeHandle(ref.handle);
        return async () => { end(); await this.askReplaced(replaced); };
      }
      if (ref.kind !== 'path') return async () => {};
      // (the tab worked in is not always the one in front: a canvas beside it may be)
      const from = this.mainOf(this.hooks.focused?.() ?? this.active);
      if (await this.openElsewhereNow(from, ref.path)) return null;
      // (its own file, by that name or another: a symbolic link to it, which is written through)
      const own = async (path: string): Promise<boolean> => { if (samePath(path, ref.path)) return true; const [a, b] = await Promise.all([realPath(path), realPath(ref.path)]); return a !== null && b !== null && samePath(a, b); };
      const before = await stampOf(ref);
      return async () => {
        // (an export that failed or was given up leaves the file as it was, and the tab too. Compared to the
        // millisecond, not as sameStamp, so that an export soon after a save is seen; a drive that keeps whole
        // seconds only can't tell, and the file counts as written)
        const now = await stampOf(ref);
        if (before && now && before.modified === now.modified && before.size === now.size && now.modified % 1000) return;
        const at = from.ref;
        if (at.kind !== 'path' || !(await own(at.path)) || from.ref !== at || !this.tabs.includes(from)) return;
        // (its own file holds the export now, perhaps only what was selected)
        this.countUnsaved(from);
        this.syncWindows(from);
        this.hooks.changed();
      };
    },
  };

  /**
   * Tabs whose file was just replaced (releaseHandle): each is brought to the front and asked about at
   * once, until it is saved under another name or discarded, so that its contents, in no file now, are
   * never left behind unnoticed. Canceling its Save window, or a save that fails, asks again. (The
   * question's button is also the click a browser needs before it opens another Save window.)
   */
  async askReplaced(tabs: readonly Tab[]): Promise<void> {
    const ask = this.hooks.replaced;
    if (!ask) return;
    const was = this.active;
    for (let t of tabs) {
      // (closed meanwhile, another window of the document has what it held)
      t = this.heirOf(t);
      while (this.tabs.includes(t) && t.dirty && t.ref.kind === 'none') {
        // (typing held in a cell by a data validation alert would be lost: asked about from where it is then)
        if (t !== this.active && !this.hooks.typingHeld?.(this.active)) this.activate(t);
        // (a figure being drawn on it goes into it first, as when a tab is closed. A structure that can't: Save As would
        // refuse, and the question come up again at once with only Discard left; the tab stays, marked unsaved)
        if (t === this.active) this.hooks.closing?.(t);
        if (this.hooks.drawingLent?.(t)) {
          this.hooks.flash(`${t.name} is in no file now: finish the structure being drawn first (Apply or Cancel), then save it under another name.`, 12000);
          break;
        }
        const answer = await ask(t.si?.fileName ?? t.name);
        if (!this.tabs.includes(t)) break;
        // (its old name would be offered otherwise: the file just saved)
        if (answer === 'save') await this.saveAs(t, true);
        else if (answer === 'discard') this.discard(t);
      }
    }
    if (this.active !== was && this.tabs.includes(was)) this.activate(was);
  }

  /** Take a tab away with what is unsaved in it, the other windows of its document too: the person said so. */
  private discard(tab: Tab): void {
    this.leavePaneOf(tab);
    this.discardedTabs.add(tab);
    if (tab.mode === 'si') this.hooks.si?.discarded(tab);
    for (const w of this.tabs.filter((t) => t.windowOf === tab)) this.drop(w);
    // (a window that is closing goes through its tabs: this one has nothing left to ask about)
    tab.dirty = false;
    this.drop(tab);
  }

  /** The tab saving to a browser's file, if any. */
  private async tabOfHandle(handle: FileHandle): Promise<Tab | null> {
    for (const t of [...this.tabs]) {
      const ref = t.ref;
      // (looked at again after the browser's answer: closed or saved somewhere else meanwhile)
      if (ref.kind === 'handle' && await sameFile(ref.handle, handle) && t.ref === ref && this.tabs.includes(t)) return t;
    }
    return null;
  }

  private async openBytesNow(bytes: Uint8Array, name: string, ref: FileRef, file: string, stamp?: FileStamp | null, at: OpenAt = {}): Promise<boolean> {
    if (this.alreadyOpen(name, ref, at, ref.kind === 'handle' ? await this.tabOfHandle(ref.handle) : null)) return true;
    const ext = extensionOf(file);
    // an SI project file opens by where it is (it is unpacked into a working copy, not read here)
    if (ext === CHEMSI.extension && this.hooks.si) {
      if (ref.kind === 'path') {
        const had = new Set(this.tabs);
        await this.hooks.si.open(ref.path, { behind: !!at.behind });
        const t = this.tabs.find((x) => !had.has(x) && x.ref.kind === 'path' && samePath(x.ref.path, ref.path));
        if (t) at.into?.push(t);
        return true;
      }
      if (this.hooks.si.openBytes) return this.hooks.si.openBytes(bytes, name, ref, stamp);
      // (a file dropped on the window comes without its place, so it couldn't be saved back)
      this.hooks.flash('Open SI project files with File ▸ Open SI Project…, or by double-clicking them.', 6000);
      return false;
    }
    // (the web version: a .zip of an SI project's folder opens as a new project, saved as a .chemsi)
    if (ext === 'zip' && this.hooks.si?.openBytes && await this.hooks.si.isProjectZip?.(bytes)) return this.hooks.si.openBytes(bytes, name, ref, stamp);
    if (ext === WORKSPACE.extension) {
      // a workspace lists files by where they are, so it needs its own place on disk
      if (ref.kind === 'path') await this.openWorkspace(new TextDecoder().decode(bytes), ref.path, at.into, at.listedBy);
      else await showError(`${name} is a workspace: open it with File ▸ Workspace ▸ Open Workspace in the desktop app.`);
      return ref.kind === 'path';
    }
    // (a ZIP's whole signature, PK\x03\x04 or an empty one's PK\x05\x06: a molfile titled PK11195 is text)
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6));
    try {
      let ok: boolean;
      let recovered: boolean | undefined;
      // (one with a password to open, named as something other than an Office file whose reader says so itself (.csv, .rtf, .doc, .xls,
      // .xltx ...): said so, not read as text or called damaged)
      if (!PASSWORD_SAID_BY_READER.includes(ext) && passwordKind(bytes) !== null) throw new Error(PASSWORD_NOTE);
      // (an OpenDocument file with a password under any name, a presentation or a drawing too, which no reader here says itself)
      if (zip && odfWithPassword(bytes)) throw new Error(ODF_PASSWORD_NOTE);
      if (isOtherDocument(bytes, file) && !TABLE_TEXT_EXTENSIONS.includes(ext)) ok = await this.openDocument(bytes, name, ref, file, at);
      else if (ext === 'xlsx' || ext === 'xlsm' || SHEET_OPEN_ONLY.includes(ext) || (zip && (zipHas(bytes, 'xl/workbook.xml') || isOds(bytes))) || isXls(bytes) || ext === 'sdf' || ext === 'sd' || TABLE_TEXT_EXTENSIONS.includes(ext)) ok = await this.openSheet(bytes, name, ref, file, at);
      // (by name too: a Word or PowerPoint macro file or template with a password is a compound file, not a ZIP, and a damaged one is no Word file inside)
      else if (ext === 'docx' || DOC_OPEN_ONLY.includes(ext) || (zip && zipHas(bytes, 'word/document.xml'))) ok = await this.openDocument(bytes, name, ref, file, at);
      else if (ext === 'pptx' || SLIDES_OPEN_ONLY.includes(ext) || zip) ok = await this.openSlides(bytes, name, ref, at);
      else if (isPictureFile(bytes, ext)) {
        // (opened as a new drawing: the picture's place isn't its file, so not in Recent and no stamp)
        ok = (await this.openPicture(bytes, name, at)).ok;
        recovered = true;
      }
      else if (isCdx(bytes)) ({ ok, recovered } = await this.openDrawing(cdxToCdxml(bytes), name, ref, at));
      else {
        const text = new TextDecoder().decode(bytes);
        const fmt = FOREIGN_EXTENSIONS.includes(ext) || !startsAsCdxml(text) ? chemFormatOf(file, text) : null;
        if (!fmt && ext === 'json') throw new Error('it isn\'t a Ketcher (KET) or ChemDoodle JSON file');
        if (fmt === 'mol') {
          // stereo given only by 3-D coordinates is kept: such a structure is laid out flat by the engine
          // (an SD file opens as a sheet, which does the same for each record: src/io/sheet-files.ts)
          const hook = this.hooks.flattenMolfile;
          const flat = hook ? await flattenFile(text, 'mol', hook) : { text, failed: 0 };
          if (hook && this.alreadyOpen(name, ref, at)) return true;
          ok = this.openForeign(fmt, flat.text, name, ref, { v3000From: text, at, unlaid: flat.failed });
        } else if (fmt) {
          // (so is a 3-D molecule of an RXN, CML or Marvin file)
          const hook = this.hooks.flattenMolfile, read = hook && SOLID_FORMATS.includes(fmt) ? readScene(fmt, text) : null;
          const flat = hook && read ? await flattenScene(read, hook) : null;
          if (hook && this.alreadyOpen(name, ref, at)) return true;
          ok = this.openForeign(fmt, text, name, ref, { at, scene: flat?.scene, unlaid: flat?.failed });
        }
        else ({ ok, recovered } = await this.openDrawing(text, name, ref, at));
      }
      // (another opening of it made its tab meanwhile, with its own stamp and note in Recent)
      if (at.there) return true;
      // a damaged file opened anyway is a new drawing: it isn't the file (not in Recent, nothing to write back to)
      const kept: FileRef = recovered ? { kind: 'none' } : ref;
      at.notTheFile = !!recovered;
      if (ok && kept.kind === 'path' && !this.quiet) this.hooks.remember?.(kept.path);
      else if (ok && kept.kind === 'handle' && !this.quiet) this.hooks.rememberHandle?.(kept.handle);
      const made = at.made ?? this.active;
      if (ok && ext === CDS.extension && made.mode === 'drawing' && !this.quiet) this.hooks.styleSheet?.(made, { ...this.docOf(made).style });
      if (ok && kept.kind !== 'none') {
        const t = made;
        // the stamp taken before the bytes were read, when the reader gave one: one taken now could
        // be of a file another program wrote since, and the next save wouldn't see that change
        t.stamp = stamp !== undefined ? stamp : await stampOf(kept);
        // (none could be taken: the file can't be told from one changed since, so the first save asks before writing over it)
        t.stampUnknown = !t.stamp && kept.kind !== 'embedded';
        this.hooks.opened?.(t);
      }
      return ok;
    } catch (e) {
      // (its tab was made, but could not be shown: it is the file's all the same, and a save of it
      // still has to see that another program changed the file)
      const t = at.made;
      if (t && this.tabs.includes(t) && !t.stamp && (t.ref.kind === 'path' || t.ref.kind === 'handle')) {
        t.stamp = stamp ?? null;
        t.stampUnknown = !t.stamp;
      }
      await showError(`Could not open ${name}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Keep `tab` from being replaced by a new or opened file (as an untouched new drawing is) until the function returned is called. */
  hold(tab: Tab): () => void {
    this.held.push(tab);
    return () => { const i = this.held.indexOf(tab); if (i >= 0) this.held.splice(i, 1); };
  }

  /**
   * The same file again: go to its tab. Asked before the file is read, and again once it is, just
   * before its tab is made: another opening of it that took longer than OPEN_WAIT_MS may have made
   * one meanwhile (nothing is waited for here, so two that end together make one tab).
   * (As the computer compares paths: on Windows, another spelling of the path in capitals is the same
   * file. The browser says whether two of its handles are one file: `byHandle`, and `at.handles` for those being opened with it.)
   */
  private alreadyOpen(name: string, ref: FileRef, at: OpenAt, byHandle: Tab | null = null): boolean {
    const same = ref.kind === 'path' ? this.tabs.find((t) => t.ref.kind === 'path' && samePath(t.ref.path, ref.path))
      : byHandle ?? this.tabs.find((t) => t.ref.kind === 'handle' && at.handles?.has(t.ref.handle));
    if (!same) return false;
    at.there = true;
    // (`at.behind`: the tab stays where it is, behind the tab showing, as a tab reopened after an
    // update does; else it comes to the front)
    if (!at.behind) this.activate(same);
    if (same.dirty && !at.behind) this.hooks.flash(`${name} is already open (with changes not saved yet).`);
    return true;
  }

  /** A tab just opened from a file: after the tab showing, and shown, or with `at.behind` left behind it (`at.made` says which it is). */
  private place(t: Tab, at: OpenAt = {}): void {
    this.tabs.splice(this.tabs.indexOf(this.active) + 1, 0, t);
    at.made = t;
    at.into?.push(t);
    // (a structure began to be drawn into the tab this copy replaces while the file was read: coming
    // to the front would end it into that tab, so the copy stays behind and is refused)
    if (!at.behind && at.keepBehind?.()) at.kept = true;
    else if (!at.behind) this.activate(t, true);
  }

  /** The tab showing, when it is new and untouched (tabs opened behind it then take its place: dropUntouched). */
  spareShowing(): Tab | null {
    return this.spare();
  }

  /**
   * Take away `t`, the new and untouched tab that was showing (spareShowing) while tabs were
   * opened behind it, now that another tab shows: as a file opened in front takes its place.
   * `changes`: its change count when it was found untouched; any change since keeps it.
   */
  dropUntouched(t: Tab, changes = t.changes): boolean {
    if (t === this.active || t === this.pane || !this.tabs.includes(t) || this.held.includes(t) || t.dirty || t.changes !== changes) return false;
    // (saved since, which sets its file and name but not its change count: kept)
    if (t.ref.kind !== 'none' || !isNewName(t.name)) return false;
    if (this.tabs.some((x) => x.windowOf === t)) return false;
    if (t.mode === 'sheet' ? t.book?.edits !== 0 : t.mode === 'document' ? t.document?.edits !== 0 : t.mode !== 'drawing' && t.deck?.edits !== 0) return false;
    this.drop(t);
    return true;
  }

  /** Whether nothing is drawn in the app's document. */
  private hostBlank(): boolean {
    const d = this.host;
    return !d.atoms.size && !d.captions.size && !d.arrows.size && !d.shapes.size;
  }

  /** The tab showing (or `t`), when it is new and untouched (an opened file takes its place). */
  private spare(t: Tab = this.active): Tab | null {
    if (!this.tabs.includes(t)) return null;
    // (made by New, not a file opened that happens to have a name like a new one's)
    if (!t.fresh || this.held.includes(t) || t.dirty || t.ref.kind !== 'none' || !isNewName(t.name)) return null;
    // another window still shows its document or sheet
    if (this.tabs.some((x) => x.windowOf === t)) return null;
    if (t.mode === 'drawing') return this.hostBlank() ? t : null;
    if (t.mode === 'sheet') return t.book?.edits === 0 ? t : null;
    if (t.mode === 'document') return t.document?.edits === 0 ? t : null;
    return t.deck?.edits === 0 ? t : null;
  }

  /** Another program's chemistry file (molfile, RXN, MRV, KET, CML, ChemDoodle JSON) as a drawing in the style new drawings start with. `v3000From`: the file as it came, when `text` is a flattened copy of it; `scene`: the file already read (flattenScene). */
  private openForeign(fmt: ChemFormat, text: string, name: string, ref: FileRef, o: { v3000From?: string; at?: OpenAt; scene?: FScene; unlaid?: number } = {}): boolean {
    const scene = o.scene ?? readScene(fmt, text);
    if (!scene) throw new Error(`it isn't a ${FORMAT_NAMES[fmt]} Chemweave can read`);
    const style = this.hooks.newStyle?.('drawing') ?? new Doc().style;
    // (a structure the engine laid out from 3-D keeps the file's own "either" bonds and has its chiral flag set)
    const { doc, stats } = sceneToDoc(scene, style, this.hooks.newPage?.() ?? null, { fromFile: true });
    const spare = o.at?.behind ? null : this.spare();
    const t = this.makeTab('drawing', name, ref);
    t.stash = doc;
    // a V3000 file is saved back as V3000
    if ((fmt === 'mol' || fmt === 'sdf' || fmt === 'rxn') && /^[ \t]*\$RXN V3000|^[ \d]+V3000[ \t]*$/m.test(o.v3000From ?? text)) t.v3000 = true;
    // a Ketcher file named .json is saved back as Ketcher, not as ChemDoodle JSON
    if (fmt === 'ket' && extensionOf(name) === 'json') t.ketJson = true;
    this.place(t, o.at);
    t.seen = this.host.version;
    if (spare) this.dropUntouched(spare);
    const parts = [counted(stats.atoms, 'atom'), counted(stats.bonds, 'bond'), ...(stats.arrows ? [counted(stats.arrows, 'arrow')] : []), ...(stats.texts ? [counted(stats.texts, 'text')] : [])];
    // (atoms the file gives no place are said, not drawn in a heap; review F554)
    const lost = scene.leftOut ? ` ${scene.leftOut} atom${scene.leftOut === 1 ? '' : 's'} with no place in the file ${scene.leftOut === 1 ? 'was' : 'were'} left out.` : '';
    // (atom lists and query bonds, which a drawing can't hold, are said too)
    const narrowed = queryNotes(scene).map((n) => ` ${n.charAt(0).toUpperCase()}${n.slice(1)}.`).join('');
    // (3-D structures the engine couldn't lay out flat, in the one message: a second would hide the rest)
    const unlaid = o.unlaid ? ` ${flattenNote(o.unlaid)}` : '';
    this.hooks.flash(`Opened ${name} (${FORMAT_NAMES[fmt]}): ${parts.join(', ')}.${unlaid}${lost}${narrowed} Save writes it back as a ${FORMAT_NAMES[fmt]}; Save As .cdxml keeps styles, shapes and everything else.`, ...(unlaid ? [8000] : []));
    return true;
  }

  /** Open a ChemDraw drawing; `recovered`: it was a damaged file, opened anyway as a new drawing that isn't the file. */
  private async openDrawing(text: string, name: string, ref: FileRef, at: OpenAt = {}): Promise<{ ok: boolean; recovered?: boolean }> {
    let read: ReturnType<typeof readCdxml>;
    try {
      read = readCdxml(text);
    } catch (e) {
      if (!(e instanceof DamagedCdxml) || !this.hooks.damagedFile) throw e;
      // a damaged file: nothing opens until the person says to try (a plain Save never writes over the original)
      if ((await this.hooks.damagedFile(name)) !== 'open') return { ok: false };
      if (this.alreadyOpen(name, ref, at)) return { ok: true };
      read = readCdxml(text, { damaged: 'open' });
    }
    const { doc, stats } = read;
    const damaged = !!stats.damaged;
    if (damaged) {
      // opened as a new, unsaved drawing under another name: Save asks where to put it
      ref = { kind: 'none' };
      name = `${name.replace(/\.[^.\\/]*$/, '')} (Recovered).cdxml`;
    }
    const spare = at.behind ? null : this.spare();
    const t = this.makeTab('drawing', name, ref);
    if (damaged) t.dirty = true;
    t.stash = doc;
    this.place(t, at);
    t.seen = this.host.version;
    if (spare) this.dropUntouched(spare);
    const sk = skippedText(stats.skipped);
    // (and what was kept as ChemDraw drew it, G1-13)
    const notes = (stats.notes ?? []).map((n) => ` ${n}`).join('');
    if (damaged) {
      this.hooks.flash(`The file was damaged, so ${name} has only what could be read: ${drawingCounts(stats)}. It is incomplete.${sk ? ` Not shown yet: ${sk}.` : ''}${notes} The original file is untouched: Save asks for a new name, so choose one that doesn't replace it.`, 15000);
      return { ok: true, recovered: true };
    }
    this.hooks.flash(`Opened ${name}: ${drawingCounts(stats)}${sk ? `. Not shown yet: ${sk}` : ''}.${notes}`);
    return { ok: true };
  }

  /**
   * A picture or PDF exported from here with the drawing inside (src/io/picture-drawing.ts): that
   * drawing, as a new drawing named after the picture. It is not the picture file, so Save asks
   * where to put it (as CDXML) rather than writing a drawing over the picture.
   */
  private async openPicture(bytes: Uint8Array, name: string, at: OpenAt = {}): Promise<{ ok: boolean }> {
    const cdxml = drawingInPicture(bytes);
    const pdf = isPdf(bytes);
    if (!cdxml) {
      throw new Error(pdf
        ? 'this PDF holds no Chemweave drawing (only PDFs exported from the Canvas do). To read the structures in it, use File ▸ Import ▸ Import Structures from PDF'
        : 'this picture holds no Chemweave drawing (only pictures exported from the Canvas do). To read the structures in it, use File ▸ Import ▸ Import Structures from Picture, or Insert ▸ Picture to place it as a picture');
    }
    return this.openDrawing(cdxml, `${name.replace(/\.[^.\\/]*$/, '')}.cdxml`, { kind: 'none' }, at);
  }

  private async openSlides(bytes: Uint8Array, name: string, ref: FileRef, at: OpenAt = {}): Promise<boolean> {
    // the PowerPoint reader loads the first time one is opened
    const { readPptx } = await import('./io/pptx-read');
    let got = readPptx(bytes);
    // canvas slides changed in PowerPoint: the canvas, or PowerPoint's slides?
    if (got.canvasEdited && (await this.hooks.canvasEdited?.(name, got.canvasEdited)) === 'slides') got = readPptx(bytes, { edited: 'slides' });
    if (this.alreadyOpen(name, ref, at)) return true;
    const spare = at.behind ? null : this.spare();
    const t = this.makeTab(got.design ? 'design' : 'slides', name, ref);
    const deck = new Deck(this.host);
    deck.master = got.master;
    deck.size = got.size;
    deck.load(got.slides.map((s) => deck.makeSlide(s.layout, s.contents, s.notes, s, got.master)), got.size, got.master, got.sections, got.settings);
    deck.kept = got.kept;
    deck.oleKept = got.oleKept;
    deck.picKept = got.picKept;
    t.deck = deck;
    this.place(t, at);
    if (spare) this.dropUntouched(spare);
    const n = got.slides.length;
    if (got.design) this.hooks.flash(`Opened ${name}.${got.warnings.length ? ' ' + got.warnings.join(' ') : ''}`, got.warnings.length ? 12000 : 3500);
    else this.hooks.flash(`Opened ${name}: ${n} slide${n === 1 ? '' : 's'}.${got.warnings.length ? ' ' + got.warnings.join(' ') : ''}`, got.warnings.length ? 12000 : 3500);
    return true;
  }

  private async openSheet(bytes: Uint8Array, name: string, ref: FileRef, file: string, at: OpenAt = {}): Promise<boolean> {
    const { book, warnings } = await this.hooks.sheets.read(bytes, file);
    if (this.alreadyOpen(name, ref, at)) return true;
    const spare = at.behind ? null : this.spare();
    const t = this.makeTab('sheet', name, ref);
    t.book = book;
    // (a copy of a CSV or SD tab kept as a workbook, opened again under the tab's name after a crash:
    // the file itself has none of the copy's formatting)
    const ext = extensionOf(name);
    if (VALUES_FILES.has(ext)) formatsRead.set(book, { ext, formats: VALUES_FILES.has(extensionOf(file)) ? formatsOf(book, ext) : new Map() });
    this.place(t, at);
    if (spare) this.dropUntouched(spare);
    const n = book.sheets.length;
    this.hooks.flash(`Opened ${name}${n > 1 ? `: ${n} sheets` : ''}.${warnings.length ? ' ' + warnings.join(' ') : ''}`, warnings.length ? 12000 : 3500);
    return true;
  }

  private async openDocument(bytes: Uint8Array, name: string, ref: FileRef, file: string, at: OpenAt = {}): Promise<boolean> {
    const { doc, warnings } = await this.hooks.documents.read(bytes, file);
    if (this.alreadyOpen(name, ref, at)) return true;
    const spare = at.behind ? null : this.spare();
    const t = this.makeTab('document', name, ref);
    t.document = new DocFile(doc);
    if ([RTF.extension, ODT.extension].includes(extensionOf(file)) && zipHas(bytes, '[Content_Types].xml')) t.wordInside = true;
    this.place(t, at);
    if (spare) this.dropUntouched(spare);
    this.hooks.flash(`Opened ${name}.${warnings.length ? ' ' + warnings.join(' ') : ''}`, warnings.length ? 12000 : 3500);
    return true;
  }

  /**
   * Open a copy (a recovery copy, an earlier version, the file as changed on disk) in a tab that
   * takes the given name and file, unsaved if `dirty`. `file` is the copy's own name, which says
   * how to read it. With `replace`, the new tab takes that tab's place, which closes without asking;
   * when that tab was closed while the copy was read, or `still` says no, the copy is not kept.
   */
  async openAs(bytes: Uint8Array, file: string, as: { name: string; ref: FileRef; dirty: boolean; stamp: FileStamp | null; stampUnknown?: boolean; replace?: Tab; still?: () => boolean; behind?: boolean; background?: boolean }): Promise<Tab | null> {
    const rep = as.replace ? this.mainOf(as.replace) : undefined;
    if (as.replace && (!this.tabs.includes(as.replace) || !this.tabs.includes(rep!))) return null;
    // (a structure for a figure or cell is being drawn into it: refused before opening anything, since opening
    // the copy brings a tab to the front, which would end that drawing into the tab being replaced)
    // (and a sheet with a cell being typed in, in this window or another of it: refused, the typing left as it is)
    const over = (r: Tab) => this.drawnOver(r) || this.typingOver(r);
    if (rep && over(rep)) return null;
    // (`behind`: a tab replaced behind the one showing, as a file reloaded from disk, is opened
    // without coming to the front, so the tab showing is never left (its typing, Outline View or
    // notes kept as they are), and an untouched new tab showing stays open)
    // (`background`: a new tab, replacing none, opened behind the tab showing, as the tabs reopened
    // after an update are)
    const at: OpenAt = { behind: (!!as.behind && !!rep && rep !== this.active) || (!!as.background && !rep) };
    if (rep) at.keepBehind = () => this.tabs.includes(rep) && over(rep);
    const before = this.active;
    if (!(await this.openBytesNow(bytes, as.name, { kind: 'none' }, file, undefined, at))) return null;
    const t = at.made;
    if (!t || !this.tabs.includes(t)) return null;
    if (at.kept) { this.drop(t); return null; }
    // (reading took a while: the tab it was to replace is gone, or changed so that it mustn't be replaced)
    // (nor while a structure for a figure or cell is drawn in the split screen's canvas being replaced:
    // the app's document holds that structure then, and the canvas waits aside until Done or Cancel)
    // another window of the document showing is left first, as on going to another tab: a cell or
    // caption being typed there is put into the document, so `still` sees it and the edit is not
    // put into the copy about to be dropped
    // (a structure being drawn there is checked first: leaving would end it into the copy being dropped)
    const old0 = rep;
    const busy = !!old0 && this.tabs.includes(old0) && over(old0);
    const shownWindow = !busy && !!old0 && this.tabs.includes(old0) && this.active !== t && this.active.windowOf === old0;
    if (shownWindow) { this.hooks.leave(this.active); this.noteChange(this.active); this.noteChange(old0); }
    else if (!busy && old0 && this.tabs.includes(old0) && before.windowOf === old0 && this.active === t) this.noteChange(old0);
    // (and a split screen canvas being replaced: a caption still being typed in it is finished there first)
    if (!busy && old0 && old0 === this.pane) { this.hooks.paneLeave?.(old0); this.noteChange(old0); }
    if (rep && (busy || !this.tabs.includes(rep) || (as.still && !as.still()))) {
      const shown = this.active === t;
      this.drop(t);
      if (shown && this.tabs.includes(before)) this.activate(before);
      if (shownWindow && this.tabs.includes(this.active)) this.hooks.enter(this.active, false);
      return null;
    }
    // a damaged drawing opened anyway is a new drawing, never its file: Save doesn't write over the original
    // (reloading a file that has been damaged since, say)
    const own = !at.notTheFile;
    const old = rep;
    if (own) {
      t.ref = as.ref;
      t.stamp = as.stamp;
      t.stampUnknown = as.stamp ? false : (as.stampUnknown ?? (old ? old.stampUnknown : undefined));
    }
    if (as.dirty) {
      t.dirty = true;
      // decks, sheets and documents work out their unsaved mark from their change counts
      t.savedEdits = -1;
    }
    if (old && this.tabs.includes(old)) {
      t.autoSave = old.autoSave;
      // (a copy kept as CDXML doesn't say which kind of .json or molfile its file is: Save goes on writing the same kind)
      if (['cdxml', 'cdx'].includes(extensionOf(file))) {
        if (old.ketJson) t.ketJson = true;
        if (old.v3000) t.v3000 = true;
      }
      // (nor does an earlier version kept as .docx: Save still doesn't turn the Word file into RTF or OpenDocument)
      if (old.wordInside && extensionOf(file) === DOCX.extension) t.wordInside = true;
      // in the split screen in the old tab's place (a canvas beside a document or sheet comes back in beside it)
      const sp = this.split;
      if (sp && (sp.left === old || sp.right === old)) {
        this.paneOut();
        this.split = { left: sp.left === old ? t : sp.left, right: sp.right === old ? t : sp.right };
        this.paneIn();
        // (a live canvas came in beside the document or sheet showing: drawn there, with its zoom and scroll restored)
        if (this.pane) this.hooks.paneEntered?.(this.pane);
        // a drawing that took a live canvas's place came to the front on opening: the document or sheet beside it shows, with the drawing beside it again
        const b = this.active === t && t.mode === 'drawing' ? this.besideOf(t) : null;
        if (b && bothLive(t.mode, b.mode)) this.activate(b);
      }
      // the other windows of the document show the new copy (and save to its file)
      // (one of them showing is left first, as on going to another tab: Read Mode, Find and a cell
      // being typed in end on the old copy, so the new one shows afresh)
      const others: Tab[] = [];
      for (const w of this.tabs) {
        if (w.windowOf !== old) continue;
        // (the file is of another kind now, put in its place by another program: the window shows that kind, or goes with the old one)
        if (!t.document && !t.book) { others.push(w); continue; }
        Object.assign(w, { windowOf: t, mode: t.mode, document: t.document, book: t.book, stamp: t.stamp, sheetState: null });
      }
      this.syncWindows(t);
      this.tabs.splice(this.tabs.indexOf(t), 1);
      this.tabs.splice(this.tabs.indexOf(old), 0, t);
      // (the tab replaced was showing, as when it came to the front while the copy was read: the copy shows)
      if (old === this.active || others.includes(this.active)) this.activate(t, true);
      for (const w of others) this.drop(w);
      this.drop(old);
      // (another window of the document is the tab showing: it shows the new copy, so what is typed there goes into the file)
      if (shownWindow && this.tabs.includes(this.active)) this.hooks.enter(this.active, false);
    }
    if (t.ref.kind !== 'none') this.hooks.opened?.(t);
    this.hooks.changed();
    return t;
  }

  // ---------------------------------------------------------------- closing

  /** How long closing a tab waits for a save of it still being written (ms), before closing anyway. */
  closeWait = 10_000;
  /** Tabs being closed now: closing one again meanwhile (Ctrl+W twice) waits for the same answer. */
  private closingNow = new Map<Tab, Promise<boolean>>();
  /** A window close (closeAll) in progress: a second close request waits for the same answer. */
  private closingAll: Promise<boolean> | null = null;
  /** Tabs whose changes were answered Don't Save while closing: an AutoSave in flight does not write over their files. */
  private discardedTabs = new Set<Tab>();
  /** Don't Save was chosen for the tab as it (or the window) closes, and not taken back: AutoSave leaves it alone. */
  discardChosen(tab: Tab): boolean { return this.discardedTabs.has(tab); }

  /** Close a tab, offering to save changes first. False when the user chose to keep it open. */
  close(tab: Tab = this.active): Promise<boolean> {
    const now = this.closingNow.get(tab);
    if (now) return now;
    const p = this.closeNow(tab).finally(() => { if (this.closingNow.get(tab) === p) this.closingNow.delete(tab); });
    this.closingNow.set(tab, p);
    return p;
  }

  /** A split screen canvas beside `tab` (or `tab` itself in the pane): a caption still being typed in it is finished there, so it is counted. */
  private leavePaneOf(tab: Tab): void {
    if (this.pane && (tab === this.pane || tab === this.active) && this.pane !== this.active) {
      this.hooks.paneLeave?.(this.pane);
      this.noteChange(this.pane);
    }
  }

  private async closeNow(tab: Tab): Promise<boolean> {
    this.hooks.closing?.(tab);
    // (a cell whose typing a data validation alert holds is answered first: leaving the sheet would drop it)
    if (this.heldTyping()) return false;
    // (a split screen canvas: a caption still being typed in it is finished there first, so it is counted)
    this.leavePaneOf(tab);
    if (tab === this.active) this.noteChange(tab);
    // another window of a document: closing it closes nothing else (the document stays open in its other tabs)
    if (tab.windowOf) { this.drop(tab); return true; }
    // (a save of it being written first: finishes before the tab is dropped or handed over, so
    // nothing is lost mid-write and the next window takes over the file as that save left it)
    const writing = this.writing.get(tab);
    if (writing) {
      // (a save that never ends, such as a network drive that stopped answering, doesn't keep the tab open)
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([writing.catch(() => {}), new Promise<void>((r) => { timer = setTimeout(r, this.closeWait); })]);
      clearTimeout(timer);
      if (!this.tabs.includes(tab)) return true;
      if (tab.windowOf) { this.drop(tab); return true; }
      if (tab === this.active) this.hooks.closing?.(tab);
      if (this.heldTyping()) return false;
      this.leavePaneOf(tab);
      if (tab === this.active || tab === this.pane || tab.mode === 'si') this.noteChange(tab);
    }
    // (an embedded object saved in its program a moment ago is brought in, unless another window of the document goes on watching it)
    if (tab.document && this.hooks.bringIn && !this.tabs.some((w) => w.windowOf === tab)) {
      await this.hooks.bringIn(tab);
      if (!this.tabs.includes(tab)) return true;
      if (tab.windowOf) { this.drop(tab); return true; }
      if (tab === this.active) this.hooks.closing?.(tab);
      if (this.heldTyping()) return false;
      this.noteChange(tab);
    }
    const heir = this.handOver(tab);
    if (heir) { this.drop(tab, heir); return true; }
    // (what is being typed in an SI project is written first, so its unsaved mark is right)
    // (or, when its place doesn't answer, nothing says that all of it is saved: asked about; while whose version of something stays is asked, that comes first)
    if (tab.mode === 'si' && this.hooks.si) { if (!(await this.siWritten(tab))) return false; }
    // (asked again when changed while it was saved: the save keeps the tab marked unsaved then)
    while (tab.dirty && this.tabs.includes(tab)) {
      if (tab !== this.active && tab !== this.pane) this.activate(tab);
      const answer = await askSaveChanges(tab.name);
      if (answer === 'cancel') return false;
      if (answer === 'save' && !(await this.saveToClose(tab))) return false;
      if (answer === 'discard') { this.discardedTabs.add(tab); this.hooks.si?.discarded(tab); break; }
      // (what was half done or typed while it saved is counted: only in this tab, when it shows; never another tab's figure)
      if (tab === this.active) this.hooks.closing?.(tab);
      if (this.heldTyping()) return false;
      // (a split screen canvas: a caption typed there while it saved is finished there, so it is counted)
      this.leavePaneOf(tab);
      if (tab.mode === 'si' && this.hooks.si) { if (!(await this.siWritten(tab))) return false; } else if (tab === this.active || tab === this.pane) this.noteChange(tab);
    }
    if (!this.tabs.includes(tab)) return true;
    this.drop(tab);
    return true;
  }

  /** What is typed in an SI project is written, before its tab closes: one that couldn't be leaves it unsaved. False: a question about it is open, and its answer comes first. */
  private async siWritten(tab: Tab): Promise<boolean> {
    const late = await this.hooks.si!.flush(tab);
    this.noteChange(tab);
    if (this.hooks.si!.asking?.(tab) || (late && questionOpen())) return false;
    if (late) tab.dirty = true;
    return true;
  }

  /** The names of the open tabs and of their files (an SI project's tab may show its title instead). */
  get namesOpen(): string[] {
    return this.tabs.flatMap((t) => (t.si?.fileName ? [t.name, t.si.fileName] : [t.name]));
  }

  /** The window that took over a closed tab's file and contents. */
  private heirs = new WeakMap<Tab, Tab>();

  /** Take a tab away (without asking). The last tab is replaced by a new drawing. `heir`: the window that has taken over its file. */
  private drop(tab: Tab, heir?: Tab): void {
    if (heir) this.heirs.set(tab, heir);
    const i = this.tabs.indexOf(tab);
    if (i < 0) return;
    this.discardedTabs.delete(tab);
    // a tab in the split screen: the split closes
    if (tab === this.pane) this.paneOut();
    if (this.besideOf(tab)) this.split = null;
    if (tab === this.active) {
      const next = this.tabs[i + 1] ?? this.tabs[i - 1];
      if (next) this.activate(next);
      else {
        // the last tab: a fresh drawing takes its place
        const t = this.newTab('drawing', this.untitled('drawing', tab));
        // with the style and page a new drawing starts with
        const st = this.hooks.newStyle?.('drawing');
        if (st) t.stash.style = { ...st };
        t.stash.page = this.hooks.newPage?.() ?? null;
        this.tabs.push(t);
        this.activate(t, true);
      }
    }
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    tab.deck?.detach();
    this.hooks.dropped?.(tab, heir);
    this.hooks.changed();
  }

  /** Whether the tab showing has typing a data validation alert holds: in no cell yet, so not in anyDirty. */
  get typingWaits(): boolean {
    return !!this.hooks.typingHeld?.(this.active);
  }

  /** Whether the tab showing has typing a data validation alert holds (said, and the close waits). */
  private heldTyping(): boolean {
    if (!this.typingWaits) return false;
    this.hooks.flash('Answer the data validation alert for the cell being typed in first.');
    return true;
  }

  /** What was just saved in the programs that embedded objects are open in goes into their documents, before the window closes or restarts. */
  async bringInSaves(): Promise<void> {
    if (!this.hooks.bringIn) return;
    await this.hooks.bringIn();
    for (const t of this.tabs) if (t.document) this.noteChange(t);
  }

  /** Before the window closes: offer to save each tab with changes. False to keep the window open. */
  closeAll(): Promise<boolean> {
    if (this.closingAll) return this.closingAll;
    const p = this.closeAllNow().finally(() => { if (this.closingAll === p) this.closingAll = null; });
    this.closingAll = p;
    return p;
  }

  private async closeAllNow(): Promise<boolean> {
    // (Don't Save counts only once every tab is answered: Cancel on a later tab keeps them all as they were)
    const discard: Tab[] = [];
    // (AutoSave waits until every tab is answered: a Don't Save already given isn't undone by an
    // AutoSave while a later tab's question or Save As dialog is open)
    // (and, once every tab is answered, it stays held while the window closes: a Don't Save
    // isn't undone by an AutoSave while saves being written are finished and the app cleans up)
    // (a close asked again, after one that didn't go through, holds it once)
    this.cancelClose();
    const release = holdSaveQuestion();
    let closing = false;
    try {
      // (what each tab answered Don't Save had then: changed again while the window waits, it is asked about again)
      const mark = (t: Tab) => `${t.changes}|${t.deck?.edits ?? ''}|${t.document?.edits ?? ''}|${t.book?.edits ?? ''}|${t.mode === 'si' ? this.hooks.si?.changes?.(t) ?? '' : ''}`;
      const marks = new Map<Tab, string>();
      // (writes that already timed out in an earlier round are not waited on for another full closeWait)
      const timedOut = new Set<Promise<unknown>>();
      // (a cell whose typing a data validation alert holds is answered first: going to another tab to ask
      // about it would drop that typing; and a caption being typed in the split screen canvas is finished there)
      if (this.heldTyping()) return false;
      const paneLeave = () => { if (this.pane && this.pane !== this.active && this.tabs.includes(this.pane)) { this.hooks.paneLeave?.(this.pane); this.noteChange(this.pane); } };
      paneLeave();
      for (;;) {
        await this.bringInSaves();
        let asked = false;
        for (const t of [...this.tabs]) {
          if (!t.dirty || t.windowOf || discard.includes(t)) continue;
          // (a project's own question that is open already is answered first, with its tab in front, where its answer is saved)
          const held = this.tabs.find((x) => x !== t && !discard.includes(x) && this.hooks.si?.asking?.(x));
          if (held) { if (held !== this.active) this.activate(held); return false; }
          this.activate(t);
          const answer = await askSaveChanges(t.name);
          asked = true;
          if (answer === 'cancel') return false;
          if (answer === 'save' && !(await this.saveToClose(t))) return false;
          // (a question that came up in that save is answered first, with its tab in front: no other tab's goes over it)
          if (answer === 'save' && this.hooks.si?.asking?.(t)) return false;
          if (answer === 'discard') { discard.push(t); this.discardedTabs.add(t); marks.set(t, mark(t)); if (t.mode === 'si') this.hooks.si?.stopAutoSave?.(t); }
        }
        // a save still being written (AutoSave's, or one started just before) is finished before the
        // window goes, as closing a tab waits for it; one that never ends doesn't keep the window open
        await this.finishWrites(timedOut);
        // (the window can still be worked in meanwhile: a change made then is asked about too, not
        // closed unsaved with its recovery copy deleted)
        // (what is half done in the tab showing, a freeform or SI text still being typed, counted first)
        this.hooks.closing?.(this.active);
        // (and the split screen canvas beside it: a caption still being typed there)
        paneLeave();
        if (this.hooks.si) {
          const si = this.hooks.si, projects = this.tabs.filter((t) => t.mode === 'si');
          const late = await Promise.all(projects.map((t) => si.flush(t)));
          for (const t of projects) this.noteChange(t);
          // (what couldn't be written is asked about, as closing the tab does)
          const lacking = projects.filter((t, i) => late[i] && this.tabs.includes(t) && !discard.includes(t));
          // (a question about one, which came up in its save too, is answered first)
          const held = projects.find((t) => this.tabs.includes(t) && !discard.includes(t) && si.asking?.(t));
          if (held && held !== this.active) this.activate(held);
          if (held || (lacking.length && questionOpen())) return false;
          for (const t of lacking) t.dirty = true;
        }
        if (this.active.mode !== 'si') this.noteChange(this.active);
        // (one changed since Don't Save was chosen for it is asked about again)
        const askAgain = () => {
          for (let i = discard.length - 1; i >= 0; i--) {
            const t = discard[i];
            if (this.tabs.includes(t) && t.dirty && marks.get(t) !== mark(t)) {
              discard.splice(i, 1);
              this.discardedTabs.delete(t);
            }
          }
        };
        askAgain();
        // (a cell whose typing a data validation alert still holds: never closed unanswered, as it isn't in the workbook yet)
        if (!discard.includes(this.mainOf(this.active)) && this.heldTyping()) return false;
        const left = () => this.tabs.some((t) => t.dirty && !t.windowOf && !discard.includes(t));
        // (an embedded object saved in its program while a question was up)
        if (asked && !left()) { await this.bringInSaves(); askAgain(); }
        if (!left()) break;
      }
      for (const t of discard) this.hooks.si?.discarded(t);
      closing = true;
      this.closingHold = release;
    } finally {
      if (!closing) {
        for (const t of discard) this.discardedTabs.delete(t);
        release();
      }
    }
    return true;
  }

  /** The hold on AutoSave a `closeAll` answered for every tab keeps while the window closes. */
  private closingHold: (() => void) | null = null;

  /** The window did not close after all (closing it failed): AutoSave goes on. */
  cancelClose(): void {
    const release = this.closingHold;
    this.closingHold = null;
    this.discardedTabs.clear();
    release?.();
  }

  /**
   * Wait for the saves being written to finish, those started meanwhile too, but no longer than
   * `closeWait` in all. (A save waiting on a question, as File Changed on Disk, waits as long.)
   * Writes in `skip` already timed out in an earlier round and are not waited on again.
   */
  async finishWrites(skip?: Set<Promise<unknown>>): Promise<void> {
    const until = Date.now() + this.closeWait;
    const waited = new Set<Promise<unknown>>(skip);
    for (;;) {
      const pending = [...this.writing.values()].filter((w) => !waited.has(w));
      const left = until - Date.now();
      if (!pending.length || left <= 0) return;
      for (const w of pending) waited.add(w);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const out = await Promise.race([Promise.allSettled(pending).then(() => false), new Promise<boolean>((r) => { timer = setTimeout(() => r(true), left); })]);
      clearTimeout(timer);
      if (out) {
        if (skip) for (const w of pending) skip.add(w);
        return;
      }
    }
  }

  get anyDirty(): boolean {
    return this.fileTabs.some((t) => t.dirty);
  }

  // ---------------------------------------------------------------- saving

  /** The tab's drawing (its document wherever it is). */
  docOf(tab: Tab): Doc {
    if (tab === this.pane && this.aside) return this.aside;
    return tab === this.active || tab === this.pane ? this.host : tab.stash;
  }

  async save(tab: Tab = this.active, how: SaveHow = 'saved'): Promise<boolean> {
    // an SI project is saved as it changes
    if (tab.mode === 'si') return this.hooks.si ? this.hooks.si.save(tab, how) : true;
    // another window of a document saves the document's file
    tab = this.mainOf(tab);
    // a file of a kind this tab can't write (a drawing opened from an old file) goes through Save As
    if (!this.savesInPlace(tab)) return how === 'autosaved' ? false : this.saveAs(tab);
    // (to the tab's file as it is when this save's turn comes: a Save As before it may change it)
    return this.writeTo(tab, null, null, how);
  }

  /**
   * Save asked for as the tab or the window closes. An SI project's save to a drive that has stopped answering
   * never ends: the tab stays open then, said so, instead of the window waiting for ever (other tabs' saves
   * say so themselves: writeTo). The person's own time, in the Save As window or at a question, doesn't count.
   */
  private async saveToClose(tab: Tab): Promise<boolean> {
    if (tab.mode !== 'si') return this.save(tab);
    const saved = await unlessStuck(this.save(tab), () => !!this.hooks.si?.stuck?.(tab));
    if (saved === null) this.hooks.flash(this.hooks.si?.slowNote?.(tab) ?? siSlowNote(tab.name), 12000);
    return !!saved;
  }

  /** Whether the save writing `ref` has gone on for too long (a drive that stopped answering). */
  isSlowSave(ref: FileRef): boolean {
    return this.slowSaves.some((s) => s.ref === ref);
  }

  /** Whether Save writes straight back to the tab's file. */
  savesInPlace(tab: Tab): boolean {
    // a drawing from Word goes back into Word
    if (tab.ref.kind === 'embedded') return tab.mode === 'drawing';
    if (tab.wordInside) return false;
    const ext = extensionOf(tab.name);
    return canSaveInPlace(tab.ref) && SAVE_TYPES[tab.mode].some((t) => t.extension === ext);
  }

  /** Whether AutoSave can keep this tab saved: it has a file it saves to without losing anything. */
  canAutoSave(tab: Tab): boolean {
    // a drawing from Word is put back when the person says (each save rewrites the Word document's copy)
    // (a workbook with macros is saved without them in any kind but .xlsm, so AutoSave leaves it alone)
    return this.savesInPlace(tab) && tab.ref.kind !== 'embedded' && !NO_AUTOSAVE.has(extensionOf(tab.name)) && !losesMacros(tab);
  }

  /** Changes whenever the tab's contents change (for AutoSave and recovery copies). */
  token(tab: Tab): number {
    return tab.deck?.edits ?? tab.book?.edits ?? tab.document?.edits ?? tab.changes;
  }

  /** The extension of the kind of file that keeps everything in the tab (a workbook with macros: .xlsm, which keeps them). */
  private fullKind(tab: Tab): string {
    return tab.mode === 'sheet' && tab.book?.macros ? XLSM.extension : SAVE_TYPES[tab.mode][0].extension;
  }

  /** Whether the tab's own file is of a kind that may keep only part of it (a .csv, a molfile, an .rtf). */
  partOnly(tab: Tab): boolean {
    return tab.mode !== 'si' && extensionOf(tab.name) !== this.fullKind(tab);
  }

  /** The drawing of the tab set aside while the app's drawing area holds a structure drawn for a figure or window; null when it isn't, or can't be told. */
  setAside(tab: Tab): Doc | null {
    return tab.book || tab.document ? null : this.hooks.setAside?.(tab) ?? null;
  }

  /** A copy of the tab in its own file type (drawings as .cdxml, sheets as .xlsx), changing nothing. */
  async copyOf(tab: Tab, whole = true, aside = false): Promise<{ name: string; data: Uint8Array }> {
    const name = withExtension(tab.name, this.fullKind(tab));
    // (`whole` false: as Save would write it, for Round-Trip Check)
    // (`aside`, a recovery copy: with a structure being drawn in its place, the tab's drawing as it was set aside)
    if (whole && !(aside && this.setAside(tab))) this.notLent(tab);
    const { data } = await this.encode(tab, name, whole, whole, undefined, false, aside);
    return { name, data: typeof data === 'string' ? new TextEncoder().encode(data) : data };
  }

  /** The tab's contents as the file `name` says (by its extension), without changing anything. */
  /** Throws LentNow when the app's drawing area holds a structure drawn for a cell, figure or window in place of this tab's drawing or slide. */
  private notLent(tab: Tab): void {
    if (!tab.book && !tab.document && this.hooks.drawingLent?.(tab)) throw new LentNow();
  }

  /**
   * Wait for the R/S and E/Z labels of everything drawn in a tab (off-screen-stereo.ts), before a
   * file or printout is made of it; false when some could not be worked out in time.
   */
  labelsReady(tab: Tab, slides?: readonly number[]): Promise<boolean> {
    if (tab.deck) {
      const deck = tab.deck, on = () => slides?.filter((i) => deck.slides[i]) ?? deck.slides.map((_, i) => i);
      // (in Slide Master view, copies of the slides as they are saved: a drawing style picked there may redraw their structures)
      return masterLabelsReady(deck, stereoReady(deck.inMasterView ? deck.asSaved(() => on().map((i) => frozenCopy(deck.docOf(i)))) : on().map((i) => deck.docOf(i))));
    }
    if (tab.book) {
      const drawn: Contents[] = [];
      for (const s of tab.book.sheets) for (const c of s.cells.values()) if (c.structure) drawn.push(c.structure.contents);
      return stereoReadyFor(drawn, tab.book.drawingStyle);
    }
    if (tab.document) {
      const t = tab.document.t;
      return stereoReadyFor(Object.values(t.objects).flatMap((o) => (o?.kind === 'drawing' ? [flippedContents(o, t.drawingStyle) ?? o.contents] : [])), t.drawingStyle);
    }
    return stereoReady([this.docOf(tab)]);
  }

  async encode(tab: Tab, name: string, saving = false, copy = false, sheet?: Sheet, keepKind = false, aside = false): Promise<{ data: string | Uint8Array; type: FileType; note: string; /** The note for a picture that could not be made (left out or stood in for), told on an AutoSave, which shows no save note. */ pictureNote?: string }> {
    const ext = extensionOf(name);
    // (asked each time: a structure may be begun or finished during any wait below)
    const docNow = () => (aside ? this.setAside(tab) : null) ?? this.docOf(tab);
    const notLent = () => { if (saving && !(aside && this.setAside(tab))) this.notLent(tab); };
    if (tab.deck) {
      const deck = tab.deck;
      const slideDoc = (i: number) => { const d = deck.docOf(i); return d === this.host ? docNow() : d; };
      const { writePptx } = await import('./io/pptx-write');
      // (a Slide Zoom's picture is saved as the slide it shows is now: that slide's own pictures and stereo labels loaded first)
      await this.labelsReady(tab);
      await zoomsReady(deck);
      // (again for what was drawn while the pictures loaded; nothing to wait for otherwise)
      const labels = await this.labelsReady(tab);
      notLent();
      // (each slide's drawing copied as it is now: writing takes a while, and meanwhile the person may go to
      // another slide or tab, which swaps drawings in and out of the app's document)
      // (in Slide Master view, the deck's own slides with the master and layouts as the view has them now)
      const told: string[] = labels ? [] : [STEREO_LEFT_OUT];
      const bytes = await writePptx(deck.asSaved(() => (aside && this.setAside(tab) ? undefined : refreshZooms(deck), {
        size: deck.size, master: deck.master, design: tab.mode === 'design', sections: deck.sectionCounts(), settings: deck.settings, kept: deck.kept, oleKept: deck.oleKept, picKept: deck.picKept,
        slides: deck.slides.map((s, i) => ({ id: s.id, layout: s.layout, doc: frozenCopy(slideDoc(i)), notes: s.notes, notesKept: s.notesKept, notesLook: s.notesLook, transition: s.transition, anims: s.anims, comments: s.comments, background: s.background, hideGraphics: s.hideGraphics, hidden: s.hidden, hf: s.hf, canvas: s.canvas, refs: s.refs, refLook: s.refLook, refList: s.refList, zotero: s.zotero, ownItems: s.ownItems })),
      })), { ...this.hooks.pptx, title: name.replace(/\.[^.]+$/, ''), notes: told });
      return { data: bytes, type: PPTX, note: saveNoteWith('', told), ...pictureNoteOf(told) };
    }
    if (tab.mode === 'sheet') {
      const book = tab.book!;
      const showing = sheet ?? book.sheet;
      // (CSV and SD files hold no pictures)
      const told: string[] = VALUES_FILES.has(ext) || await this.labelsReady(tab) ? [] : [STEREO_LEFT_OUT];
      const data = await this.hooks.sheets.write(book, name, told, { sheet: showing, whole: copy });
      // CSV files keep only the values of the sheet showing, SD files its structures and values: said
      // here, asked about before writing when something is left out (writeOnce)
      const note = ext === 'csv' || ext === 'sdf' || ext === 'sd' ? ` (${book.sheets.length > 1 ? `only the sheet "${showing.name}", ` : ''}${ext === 'csv' ? 'values only' : 'structures and values only'}: save as .xlsx to keep formulas and formatting)`
        : (ext === 'xlsx' && book.macros ? ' (its macros are left out: save as .xlsm to keep them)' : '') + excelLimitNote(book);
      return { data, type: ext === 'csv' ? CSV : ext === 'sdf' || ext === 'sd' ? SDF : ext === 'xlsm' ? XLSM : XLSX, note: saveNoteWith(note, told), ...pictureNoteOf(told) };
    }
    if (tab.mode === 'document') {
      const notes: string[] = await this.labelsReady(tab) ? [] : [STEREO_LEFT_OUT];
      // the contents' page numbers come from the printed pages, whatever view shows
      tab.document!.printLayout();
      // (the note is of the text written: the person may edit it while it is being written)
      const text = tab.document!.t;
      const data = await this.hooks.documents.write(text, name, notes);
      return { data, type: ext === 'rtf' ? RTF : ext === 'odt' ? ODT : DOCX, note: saveNoteWith(documentSaveNote(name, hasChangesAnywhere(text)), notes), ...pictureNoteOf(notes) };
    }
    // (`keepKind`: a copy of the tab under a name of the workspace's choosing is the same file kind,
    // so a Ketcher tab stays Ketcher; without it a Save As to another .json name is ChemDoodle JSON)
    const exchange = ext === 'json' && tab.ketJson && (name === tab.name || copy || keepKind) ? KET : CHEM_EXCHANGE.find((t) => t.extension === ext);
    if (exchange) return exchangeFile(docNow(), exchange, name, tab.v3000);
    // (a picture ChemDraw can't hold, SVG or WebP, goes in as a PNG of it: one still loading is waited for)
    await picturesDecoded([...docNow().shapes.values()].map((s) => s.src ?? '').filter((u) => /^data:image\/(?:svg\+xml|webp)[;,]/i.test(u)));
    const labels = await (aside && this.setAside(tab) ? stereoReady([docNow()]) : this.labelsReady(tab)) ? [] : [STEREO_LEFT_OUT];
    notLent();
    const told: string[] = [];
    // (a copy kept for recovery or a restart has what only a CDX file holds too: the drawing may go back to one)
    // (asked before the pages are moved to the first one, which would count as an edit of every structure)
    const stale = labels.length ? staleStereoLabels(docNow()) : undefined;
    const text = atFirstPage(docNow(), () => writeCdxml(docNow(), { name, textMeasure: this.hooks.measure, cdx: ext === 'cdx' || copy, notes: told, staleStereoOut: stale }));
    if (ext !== 'cdx') return { data: text, type: CDXML, note: saveNoteWith(told.length ? ` (${told.join('; ')})` : '', labels) };
    const data = cdxmlToCdx(text, told);
    return { data, type: CDX, note: saveNoteWith(told.length ? ` (${told.join('; ')})` : '', labels) };
  }

  /** Said once per tab after a Word or PowerPoint save that holds structures. */
  private officeNoteFor(tab: Tab, name: string): string {
    // (a Word or PowerPoint file whose structures are saved as ChemDraw objects: they are not pictures there)
    const ext = extensionOf(name);
    const objects = (program: 'Word' | 'PowerPoint', types: RegExp) => types.test(ext) && !!this.hooks.chemdrawObjects?.(program);
    // (the slides, not the layout pages Slide Master view shows in their place)
    if (tab.deck && tab.mode !== 'design' && tab.deck.outOfView(() => tab.deck!.slides.some((_, i) => tab.deck!.docOf(i).atoms.size))) return objects('PowerPoint', /^(pptx|pptm|potx|potm|ppsx|ppsm)$/) ? '' : officeNote(tab, 'PowerPoint');
    if (tab.mode === 'document' && hasStructures(tab.document!.t)) return objects('Word', /^(docx|docm|dotx|dotm)$/) ? '' : officeNote(tab, 'Word');
    return '';
  }

  /** Tabs whose Save has just asked about keeping the CSV or SD format, a workbook chosen: Save As does not ask again. */
  private workbookChosen = new WeakSet<Tab>();

  async saveAs(tab: Tab = this.active, another = false): Promise<boolean> {
    const asWorkbook = this.workbookChosen.delete(tab);
    if (tab.mode === 'si') return this.hooks.si ? this.hooks.si.saveAs(tab, another) : false;
    return this.saveAsTelling(this.mainOf(tab), [], asWorkbook, another ? freeName(tab.name, this.namesOpen) : undefined);
  }

  /** What was done for a Save As that then wasn't saved, still to be told. */
  private tellUnsaved(said: string[]): false {
    if (said.length) this.hooks.flash(said.join(' '), 9000);
    return false;
  }

  /** Save As, with `said` to tell in its message: from a Save As before it that ended in asking for another place. */
  private async saveAsTelling(tab: Tab, said: string[], asWorkbook = false, suggest?: string): Promise<boolean> {
    this.savingAs.set(tab, (this.savingAs.get(tab) ?? 0) + 1);
    const replaced: Tab[] = [], ends: (() => void)[] = [];
    try { return await this.saveAsNow(tab, said, asWorkbook, replaced, ends, suggest); } finally {
      for (const end of ends) end();
      const n = this.savingAs.get(tab)! - 1;
      if (n) this.savingAs.set(tab, n); else this.savingAs.delete(tab);
      await this.askReplaced(replaced);
    }
  }

  /** `replaced`: given the tabs whose file this save takes. `ends`: given what to call when it is over. `suggest`: the name the Save window offers. */
  private async saveAsNow(tab: Tab, said: string[], asWorkbook: boolean, replaced: Tab[], ends: (() => void)[], suggest = tab.name): Promise<boolean> {
    // (the sheet showing as the save starts: a CSV or SD file is of it, whichever is showing by the time it is written)
    const showing = tab.book?.sheet;
    const types = SAVE_TYPES[tab.mode];
    const ext = extensionOf(tab.name);
    // (a file of another kind, such as a template, as the usual kind: a workbook with macros as .xlsm)
    // (a CSV or SD file that would leave something out is offered as a workbook first, as its copy in a workspace is)
    const lost = tab.book && VALUES_FILES.has(ext) ? valuesFileLeavesOut(tab.book, ext) : '';
    let workbook = lost !== '', asked = false;
    // (in a browser the question about keeping the format comes first, and is not asked again as the file is
    // written: one with no Save window downloads the name offered, and one with it empties the file chosen there
    // at once, so Cancel after it would leave that file with nothing in it)
    if (workbook && !asWorkbook && this.hooks.valuesFile && savesInBrowser()) {
      const answer = await this.hooks.valuesFile(tab.name, ext === 'csv' ? 'csv' : 'sd', lost);
      if (answer === 'cancel' || !this.tabs.includes(tab)) return this.tellUnsaved(said);
      workbook = answer === 'save-as';
      asked = !workbook;
    }
    const first = (tab.wordInside ? DOCX : workbook ? (tab.book!.macros ? XLSM : XLSX) : types.find((t) => t.extension === (ext === 'sd' ? SDF.extension : ext))) ?? (tab.book?.macros ? XLSM : types[0]);
    const target = await saveFileDialog(withExtension(suggest, first.extension), [first, ...types.filter((t) => t !== first)]).catch(async (e) => { await showError(String(e)); return null; });
    if (!target) return this.tellUnsaved(said);
    // (two tabs on one file would each write over what the other saved, without a word)
    if (target.ref.kind === 'path' && await this.openElsewhereNow(tab, target.ref.path)) {
      await showError(`${target.name} is open in another tab: close it first, or choose another name.`);
      return this.tellUnsaved(said);
    }
    let end: (() => void) | undefined;
    if (target.ref.kind === 'handle') {
      const { handle } = target.ref;
      const taken = await this.takeHandle(handle, tab).catch(async (e) => { await showError(`Could not save ${target.name}: ${e instanceof Error ? e.message : String(e)}`); return null; });
      if (!taken) return this.tellUnsaved(said);
      for (const t of taken.replaced) replaced.push(t);
      ends.push(end = taken.end);
      // (its own file, emptied by now: what the tab holds is unsaved if this save fails or is canceled)
      if (tab.ref.kind === 'handle' && await sameFile(tab.ref.handle, handle)) {
        this.countUnsaved(tab);
        tab.stamp = await inTime(stampOf(tab.ref), this.slowAfter, '').catch(() => null);
        tab.stampUnknown = !tab.stamp;
        this.syncWindows(tab);
        this.hooks.changed();
        this.hooks.secure?.([tab]);
      }
    }
    const more = (await this.hooks.beforeSaveAs?.(tab, target.name)) ?? [];
    // (another format chosen in the Save window than the one asked about is asked about on its own)
    const kind = (e: string) => (e === 'sd' ? 'sdf' : e);
    return this.writeTo(tab, target.ref, target.name, 'saved', [...said, ...more], asked && kind(extensionOf(target.name)) === kind(ext), false, end, showing);
  }

  /** The picture note AutoSave last said for each tab (said once for each note, again when a different one comes). */
  private autoTold = new WeakMap<Tab, string>();

  /** Each tab's save in progress (the last one started), which the next save of it waits for. */
  private writing = new Map<Tab, Promise<unknown>>();

  /** Tabs whose Save As is under way, its window for choosing a file included (how many, for one asked for twice). */
  private savingAs = new Map<Tab, number>();

  /** Whether a save of the tab is under way (any question it asks first, and Save As's own window, included). */
  saving(tab: Tab): boolean {
    tab = this.mainOf(tab);
    return this.writing.has(tab) || this.savingAs.has(tab);
  }

  /** Write the tab to `ref` as `name`; null for both: to the tab's own file, as it is when this save's turn comes. `asked`: keeping its CSV or SD format was asked about already. `own`: the app made the name up (io/files.ts writeFile); 'new': only as a new file too, and the failure for one there already (fileThereAlready) is thrown on, for the caller to choose another name. `end`: lets go of the file this save took (takeHandle), when another place is asked for instead. */
  private async writeTo(tab: Tab, ref: FileRef | null, name: string | null, how: SaveHow = 'saved', said: string[] = [], asked = false, own: boolean | 'new' = false, end?: () => void, showing = tab.book?.sheet, keepKind = false): Promise<boolean> {
    // one save of a tab at a time, in the order they were asked for: an earlier save (AutoSave)
    // finishing after a later one would put the older contents back in the file
    const before = this.writing.get(tab);
    let finished!: () => void;
    const mine = new Promise<void>((r) => { finished = r; });
    this.writing.set(tab, mine);
    let slowNow!: () => void;
    const slow = new Promise<'slow'>((r) => { slowNow = () => r('slow'); });
    this.turnsSlow.set(mine, slow);
    // (listed before anyone waiting for it is told, so that none of them writes beside it)
    const going: Going = { on: false, turn: ++this.turns, slow: (to) => { going.late = true; this.slowSaves.push({ tab, ref: to, turn: going.turn, done: mine }); slowNow(); } };
    /** Whether an earlier save to the same file has still not ended. */
    const stuck = async () => {
      const at = ref ?? tab.ref;
      for (const s of this.slowSaves) {
        if (s.ref === at || (s.ref.kind === 'path' && at.kind === 'path' && samePath(s.ref.path, at.path))) return s;
        if (s.ref.kind === 'handle' && at.kind === 'handle' && await sameFile(s.ref.handle, at.handle) && this.slowSaves.includes(s)) return s;
      }
      return undefined;
    };
    if (before) await Promise.race([before, this.turnsSlow.get(before) ?? before]);
    const held = this.slowSaves.length ? await stuck() : undefined;
    if (held) {
      // (a second write beside it could finish first, and the older contents then go over it)
      finished();
      if (this.writing.get(tab) === mine) { if (held.tab === tab || this.heirOf(held.tab) === tab) this.waitFor(tab, held.done); else this.writing.delete(tab); }
      if (how !== 'autosaved') this.hooks.flash(stillSavingNote(name ?? tab.name), 12000);
      return false;
    }
    const writing = this.writeInTurn(tab, ref, name, how, said, asked, own, showing, keepKind, going).finally(() => {
      finished();
      this.slowSaves = this.slowSaves.filter((s) => s.done !== mine);
      // (one before it that is still going on is what closing the tab waits for)
      const ahead = this.slowAhead(tab);
      if (this.writing.get(tab) === mine) { if (ahead) this.waitFor(tab, ahead.done); else this.writing.delete(tab); }
      if (going.on) this.hooks.written?.(tab, going.to);
    });
    const got = await Promise.race([writing, slow]);
    if (got === 'slow') {
      // (it goes on by itself: done later, the tab is marked saved as any save marks it)
      writing.catch(() => {});
      this.hooks.flash(stillSavingNote(name ?? tab.name), 12000);
      return false;
    }
    // (Save As, asked once this save is over)
    // (this one is over then: that Save As may choose the same file. Another Save As of the tab still waiting keeps its own)
    if (got === 'save-as') end?.();
    if (got === 'save-as') return said.length ? this.saveAsTelling(tab, said, this.workbookChosen.delete(tab)) : this.saveAs(tab);
    return got || this.tellUnsaved(said);
  }

  /** writeTo's save, once its turn has come. */
  private async writeInTurn(tab: Tab, ref: FileRef | null, name: string | null, how: SaveHow, said: string[], asked: boolean, own: boolean | 'new', showing: Sheet | undefined, keepKind: boolean, going: Going): Promise<boolean | 'save-as'> {
    if (ref !== null && name !== null) return this.writeOnce(tab, ref, name, how, going, said, asked, own, showing, keepKind);
    // a Save As that went first moved the tab to another file: Save follows it there, and AutoSave
    // only when it keeps that file saved (else it is dropped, and the changes stay unsaved)
    if (how === 'autosaved' && !this.canAutoSave(tab)) return false;
    // (a Save As to another file still going on, on a slow drive: the changes are to go there, and the file before it stays as it was. AutoSave tries again later)
    const ahead = how === 'autosaved' ? this.slowAhead(tab) : undefined;
    if (ahead && ahead.ref !== tab.ref && !sameRef(ahead.ref, tab.ref)) return false;
    // (Work on a Copy chosen while it waited: the copy has no file, so it is asked where to put it)
    // (nor is anyone asked about a tab closed meanwhile)
    if (!this.savesInPlace(tab)) return this.tabs.includes(tab) ? 'save-as' : false;
    return this.writeOnce(tab, tab.ref, tab.name, how, going, [], false, false, showing);
  }

  /** How long a file may take to be written before the person is told that it is still being saved. */
  slowAfter = 30_000;
  /** Resolves once a save being waited for (`writing`) is taking too long. */
  private turnsSlow = new WeakMap<Promise<unknown>, Promise<'slow'>>();
  /** How many saves have been asked for (Going's `turn`). */
  private turns = 0;
  /** The last save each tab took its file from, and that file. */
  private lastSaved = new WeakMap<Tab, { turn: number; ref: FileRef }>();
  /** The saves that took too long and have not ended, with the file each is writing. */
  private slowSaves: { tab: Tab; ref: FileRef; turn: number; done: Promise<unknown> }[] = [];

  /** The slow save of the tab still going on that its file may yet come from: none asked for after it is over (that one's file stays). */
  private slowAhead(tab: Tab): { ref: FileRef; done: Promise<unknown> } | undefined {
    const over = this.lastSaved.get(tab)?.turn ?? 0;
    return this.slowSaves.filter((s) => (s.tab === tab || this.heirOf(s.tab) === tab) && s.turn > over).pop();
  }

  /** Whether the tab's drawing is in the app's document now (it shows, or is beside the tab showing). */
  private isLive(tab: Tab): boolean {
    return tab === this.active || (tab === this.pane && !this.aside);
  }

  /** A drawing tab's count of changes, with any made in the app's document since it was last looked at. */
  private countChanges(tab: Tab): number {
    if (this.isLive(tab) && this.host.version !== tab.seen) {
      tab.seen = this.host.version;
      tab.changes++;
    }
    return tab.changes;
  }

  private async writeOnce(tab: Tab, ref: FileRef, name: string, how: SaveHow, going: Going, said: string[] = [], asked = false, own: boolean | 'new' = false, showing = tab.book?.sheet, keepKind = false): Promise<boolean | 'save-as'> {
    const auto = how === 'autosaved';
    // what the tab holds now: changes made while the file is being written stay unsaved
    const edits = tab.deck?.edits ?? tab.book?.edits ?? tab.document?.edits ?? 0;
    // a drawing's changes are counted in tab.changes (the app's document counts them while it shows the
    // tab, and the tab may come to the front or go behind while the file is written): what it was
    // when the drawing was encoded tells whether it changed since
    const drawing = !tab.deck && !tab.book && !tab.document;
    let changes = 0;
    let was = tab.ref;
    // (Work on a Copy chosen while a save to the tab's own file was under way: that file is someone else's to save now)
    // (also where another window of the document took over from the tab, closed meanwhile: heirOf)
    const moved = (from: FileRef) => {
      const at = (r: FileRef) => r === from || sameRef(r, from), heir = this.heirOf(tab);
      // (that window has the file as it was until this save hands it on: savedFor)
      return !at(tab.ref) || (heir !== tab && !at(heir.ref) && heir.ref !== was && !sameRef(heir.ref, was));
    };
    // (a slow Save As asked for before this save, which ended while this one waited or wrote: this one is the later, and the tab
    // goes with it, from the file that one gave it)
    const followEarlier = () => {
      const last = this.lastSaved.get(tab);
      if (last && last.turn < going.turn && moved(was) && (last.ref === tab.ref || sameRef(last.ref, tab.ref))) was = tab.ref;
    };
    const movedOff = () => { followEarlier(); return (ref === was || sameRef(ref, was)) && moved(was); };
    const saidMoved = () => { this.hooks.flash(`${name} was already being saved when the copy was made, so your last changes are in it too. ${this.heirOf(tab).name} is still to be saved.`, 9000); return false; };
    let enc;
    try {
      if (auto && (!this.tabs.includes(tab) || this.discardedTabs.has(tab) || saveQuestionOpen())) return false;
      // a CSV or SD file that would leave something out (another sheet, formulas, formatting) is
      // asked about first, as Excel asks whether to keep using that format; and a CSV or SD tab
      // saved as a workbook whose long text an Excel cell can't hold, which it would shorten
      if (tab.book && !auto) {
        const ext = extensionOf(name);
        const lost = VALUES_FILES.has(ext) ? valuesFileLeavesOut(tab.book, ext) : '';
        if (lost && !asked && this.hooks.valuesFile) {
          const answer = await this.hooks.valuesFile(name, ext === 'csv' ? 'csv' : 'sd', lost);
          if (answer === 'cancel') {
            // (the format was chosen in the browser's Save window, which had emptied the file by then)
            if (ref.kind === 'handle' && ref !== tab.ref) this.hooks.flash(`${name} was not saved. It is empty now: the browser empties a file as it is chosen in its Save window.`, 9000);
            return false;
          }
          if (answer === 'save-as') { this.workbookChosen.add(tab); return 'save-as'; }
        }
        if ((ext === 'xlsx' || ext === 'xlsm') && VALUES_FILES.has(extensionOf(tab.name)) && excelLimitNote(tab.book) && this.hooks.excelLimit && !(await this.hooks.excelLimit(name))) return false;
      }
      const go = (await this.hooks.beforeWrite?.(tab, ref, name, how)) ?? 'go';
      if (go === 'stop') return false;
      if (go === 'save-as') return 'save-as';
      // (from here on the file counts as being written, until this save says it is over: writeTo)
      going.on = true;
      going.to = ref;
      // (Save Workspace's save of a tab closed with Don't Save meanwhile)
      if (this.quiet && this.discardedTabs.has(tab)) return false;
      if (auto && (!this.tabs.includes(tab) || this.discardedTabs.has(tab) || saveQuestionOpen())) return false;
      // a drawing on a fixed page is moved back onto it first: that move is saved, so it leaves nothing unsaved
      // (changes made before it are counted first, so only the move itself goes uncounted)
      if (drawing && tab.mode === 'drawing') {
        this.countChanges(tab);
        keepOnPage(this.docOf(tab));
        if (this.isLive(tab)) tab.seen = this.host.version;
      }
      // (a structure drawn in the drawing area while beforeWrite waited, as on a question about the file:
      // the area holds that structure now, never written over the file; a slide's drawing too. Checked
      // again by encode after each wait of its own, as for pictures to decode)
      this.notLent(tab);
      // (the drawing is read now, at once: changes from here on stay unsaved)
      if (drawing) changes = this.countChanges(tab);
      enc = await this.encode(tab, name, true, false, showing, keepKind);
      // (an AutoSave already encoding when the Save Changes question opened or Don't Save was chosen
      // stops before writing over the file)
      if (auto && (!this.tabs.includes(tab) || this.discardedTabs.has(tab) || saveQuestionOpen())) return false;
      if (movedOff()) return false;
      // (formatting added while the file is written isn't in it)
      const formats = tab.book && VALUES_FILES.has(extensionOf(name)) ? formatsOf(tab.book, extensionOf(name)) : null;
      const slowly = setTimeout(() => going.slow(ref), this.slowAfter);
      try { await writeFile(ref, name, enc.data, enc.type, { own: !!own, ...(own === 'new' ? { createNew: true } : {}) }); } finally { clearTimeout(slowly); }
      // (what a CSV or SD file was saved with is what it was asked about: the next save asks only about what is added)
      if (tab.book && formats) formatsRead.set(tab.book, { ext: extensionOf(name), formats });
      if (!auto) { enc.note = saveNoteWith(enc.note, [...said, this.officeNoteFor(tab, name)]); this.autoTold.delete(tab); }
      // (AutoSave shows no save note: a picture it could not make, or a PivotTable saved as plain cells, is still said, once until a save has none to say, as Save says it)
      // (nor does it ask before it shortens text that an Excel cell can't hold: said the same way)
      else {
        const cut = tab.book && (enc.type === XLSX || enc.type === XLSM) ? excelLimitNote(tab.book).trim().replace(/^\((.)(.*)\)$/, (_, a: string, b: string) => `${a.toUpperCase()}${b}.`) : '';
        const note = [enc.pictureNote, cut].filter(Boolean).join(' ');
        if (!note) this.autoTold.delete(tab);
        else if (this.autoTold.get(tab) !== note) { this.autoTold.set(tab, note); this.hooks.flash(`${name} was saved. ${note}`, 8000); }
      }
      // later saves of a ChemDraw file rewrite only what changed since this one (unless it changed while being written)
      if (enc.type === CDXML && this.countChanges(tab) === changes) adoptSaved(this.docOf(tab), enc.data as string);
    } catch (e) {
      if (e instanceof LentNow) {
        if (!auto) this.hooks.flash(`${tab.name} was not saved: finish the structure being drawn first (Apply or Cancel), then save.`, 7000);
        return false;
      }
      if (own === 'new' && fileThereAlready(e)) throw e;
      const msg = `Could not save ${name}: ${e instanceof Error ? e.message : String(e)}`;
      if (auto) this.hooks.autoSaveFailed?.(this.heirOf(tab), msg);
      else await showError(msg);
      return false;
    }
    // (the write had begun by then: the copy stays a copy, unsaved, and what went to the file is said)
    // (nor is anything said when it took so long that the tab was saved as another file meanwhile)
    if (movedOff()) return going.late && this.heirOf(tab).ref.kind !== 'none' ? false : saidMoved();
    // (a Save As that took so long that a save asked for after it is over, or that a copy was made: the tab stays with that file)
    if (going.late && !(ref === was || sameRef(ref, was)) && (moved(was) || (this.lastSaved.get(this.heirOf(tab))?.turn ?? 0) > going.turn)) return false;
    if (!drawing) {
      tab.savedEdits = edits;
      tab.dirty = (tab.deck?.edits ?? tab.book?.edits ?? tab.document?.edits) !== edits;
    } else {
      tab.dirty = this.countChanges(tab) !== changes;
    }
    tab.ref = ref;
    tab.name = name;
    // (another window that took over from the tab goes with it: savedFor)
    for (const t of [tab, this.heirOf(tab)]) this.lastSaved.set(t, { turn: going.turn, ref });
    const { savedAt, savedHow, ketJson, wordInside, macrosLeftOut } = tab;
    // (saved by hand without its macros: AutoSave may save it from here on)
    if (tab.book?.macros && !auto) tab.macrosLeftOut = extensionOf(name) !== XLSM.extension;
    // (which JSON the file now holds: Ketcher's only when it was just written as KET, so a Save As to
    // another .json name, written as ChemDoodle JSON, is saved as that again)
    if (enc.type === KET) tab.ketJson = true; else delete tab.ketJson;
    delete tab.wordInside;
    const at = tab.savedAt = Date.now();
    tab.savedHow = how;
    // (the file is written: a drive that stops answering now leaves it unchecked, as one that can't tell)
    const stamp = await inTime(stampOf(ref), this.slowAfter, '').catch(() => null);
    if (ref.kind !== 'none' && moved(ref)) {
      // (nor is the copy said to be saved, or to hold what the file does)
      if (tab.savedAt === at) Object.assign(tab, { savedAt, savedHow });
      Object.assign(tab, { ketJson, wordInside, macrosLeftOut });
      return going.late && this.heirOf(tab).ref.kind !== 'none' ? false : saidMoved();
    }
    tab.stamp = stamp;
    // (one that couldn't be taken leaves the file unchecked: the next save asks, as an SI project's does)
    tab.stampUnknown = !tab.stamp && (ref.kind === 'path' || ref.kind === 'handle');
    // (typed in while its stamp was read, in another window too: that is unsaved)
    if (!drawing) tab.dirty = (tab.deck?.edits ?? tab.book?.edits ?? tab.document?.edits) !== edits;
    const of = this.savedFor(tab, was);
    this.syncWindows(of);
    this.hooks.saved?.(of, typeof enc.data === 'string' ? new TextEncoder().encode(enc.data) : enc.data, how, was);
    if (ref.kind === 'path' && !this.quiet) this.hooks.remember?.(ref.path);
    else if (ref.kind === 'handle' && !this.quiet) this.hooks.rememberHandle?.(ref.handle);
    this.hooks.changed();
    if (!auto) this.hooks.flash((ref.kind === 'none' ? `Downloaded ${name}` : ref.kind === 'embedded' ? `Put the drawing back in ${ref.doc || ref.app}` : `Saved ${name}`) + enc.note, enc.note ? 8000 : 3500);
    return true;
  }

  // ---------------------------------------------------------------- workspaces

  /** Tabs with no file on disk yet (new, or downloaded in a browser): Save Workspace puts them in its folder. */
  get unsavedTabs(): Tab[] {
    // (a drawing being edited from Word or PowerPoint is saved back there, not into a workspace)
    return this.fileTabs.filter((t) => t.ref.kind !== 'path' && t.ref.kind !== 'embedded');
  }

  /**
   * File > Workspace > Save Workspace: save the tabs and a list of them to `path`. Tabs that were never saved
   * go into the workspace file's folder; with `copyIn`, so do copies of files kept in other folders
   * (their tabs then save to the copies). With `saveChanges`, unsaved changes to files already on
   * disk are saved too. False if a file couldn't be written (the error has been shown).
   */
  async saveWorkspace(path: string, opts: { copyIn: boolean; saveChanges: boolean }): Promise<boolean> {
    this.quiet = true;
    try { return await this.saveWorkspaceFiles(path, opts); } finally { this.quiet = false; }
  }

  private async saveWorkspaceFiles(path: string, opts: { copyIn: boolean; saveChanges: boolean }): Promise<boolean> {
    const folder = folderOf(path);
    this.noteChange();
    const taken = new Set<string>();
    // a drawing being edited from Word or PowerPoint keeps its way back there: not written into the workspace or listed in it
    const own = this.fileTabs.filter((t) => t.ref.kind !== 'embedded');
    for (const t of own) {
      // (relativeTo gives a name in the folder, "figs/a.cdxml" below it, or the full path outside; a backslash in a Mac or Linux name is no subfolder)
      const inFolder = t.ref.kind === 'path' && relativeTo(folder, t.ref.path) !== t.ref.path && !relativeTo(folder, t.ref.path).includes('/');
      if (t.ref.kind === 'path' && inFolder) taken.add(baseName(t.ref.path));
    }
    // (closed while another was being written, with Don't Save or a save of its own: it isn't written again, nor listed)
    const gone = (t: Tab) => !this.tabs.includes(t) || this.discardedTabs.has(t);
    const later = new Set<Tab>();
    for (const t of own) {
      if (gone(t)) {
        // (the window closing was answered Don't Save for it, and may yet be cancelled: asked again at the end)
        if (this.tabs.includes(t) && !later.has(t)) { later.add(t); own.push(t); }
        continue;
      }
      const onDisk = t.ref.kind === 'path';
      const outside = onDisk && relativeTo(folder, (t.ref as { path: string }).path) === (t.ref as { path: string }).path;
      if (!onDisk || (opts.copyIn && outside)) {
        // into the workspace folder, under a name no other file there has
        // (a drawing whose own file type can't keep everything in it is copied as a Chemweave file, as a
        // workbook read from a CSV file is copied as a workbook: the copy is the tab's file from then on)
        const drawingLoses = t.mode === 'drawing' && !t.book && !t.document && drawingFileLoses(this.docOf(t), extensionOf(t.name), !!t.ketJson);
        const ext = t.wordInside ? DOCX.extension : drawingLoses ? SAVE_TYPES[t.mode][0].extension
          : copyExtension(t.mode, t.name, !!t.book?.macros, t.book?.sheets.length ?? 1, !!t.book && (valuesFileLoses(t.book.sheet, extensionOf(t.name)) || formattedByHand(t.book)));
        const first = safeFileName(withExtension(t.name, ext));
        let name = freeName(first, taken);
        // (a file that arrives there between the look and the write is not replaced: the next name is tried)
        // (the CSV or SD question is asked again where the tab was changed since it was: more may be left out now)
        let askedAt: number | undefined;
        for (let tries = 0, written = false; !written; tries++) {
          while (await pathExists(joinPath(folder, name))) { taken.add(name); name = freeName(first, taken); }
          taken.add(name);
          const asked = tries > 0 && askedAt === t.book?.edits;
          if (!asked) askedAt = t.book?.edits;
          try {
            // (keepKind: the name is the workspace's, so the file is written as what the tab holds, Ketcher JSON included)
            if (!(await this.writeTo(t, { kind: 'path', path: joinPath(folder, name) }, name, 'saved', [], asked, 'new', undefined, undefined, true))) { if (gone(t)) break; return false; }
            written = true;
          } catch (e) {
            if (!fileThereAlready(e) || tries >= 100) { await showError(`Could not save ${name}: ${e instanceof Error ? e.message : String(e)}`); return false; }
            name = freeName(first, taken);
          }
        }
      } else if (t.dirty && opts.saveChanges) {
        if (!(await this.save(t)) && !gone(t)) return false;
      }
    }
    // (an SI project's file is listed where it is, never copied; a project kept as a folder has no file to open it by)
    const listed = this.tabs.filter((t) => (own.includes(t) && t.ref.kind === 'path') || (t.mode === 'si' && t.ref.kind === 'path' && extensionOf(t.ref.path) === CHEMSI.extension));
    if (opts.saveChanges) for (const t of listed) if (t.mode === 'si' && !gone(t) && t.dirty && !(await this.save(t)) && !gone(t)) return false;
    const index = new Map(listed.map((t, i) => [t, i]));
    const tabs: WorkspaceEntry[] = listed.map((t) => {
      // (the split screen: the left tab names the right one)
      const sp = this.split, p = sp && sp.left === t && index.has(sp.right) ? index.get(sp.right)! : undefined;
      return { file: relativeTo(folder, (t.ref as { path: string }).path), ...(p !== undefined ? { beside: p } : {}) };
    });
    try {
      const text = workspaceText({ tabs, active: Math.max(0, listed.indexOf(this.mainOf(this.active))) });
      await writeFile({ kind: 'path', path }, baseName(path), text, WORKSPACE);
      rememberOwnWorkspace(path, text);
    } catch (e) {
      await showError(`Could not save the workspace: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    this.workspacePath = path;
    this.hooks.remember?.(path);
    this.hooks.flash(`Saved workspace ${baseName(path)} with ${tabs.length} tab${tabs.length === 1 ? '' : 's'}.`);
    return true;
  }

  /**
   * File > Workspace > Open Workspace: open every file a workspace lists, in order, beside the tabs already
   * open (a file already open just goes to its tab). Files that can't be found are named, not stopped for.
   * `into`: the tabs it opens are added to it. `listedBy`: the workspace that lists it, which shows its tab in its own turn.
   */
  async openWorkspace(text: string, path: string, into: Tab[] = [], listedBy?: Listing): Promise<void> {
    // a workspace that lists a workspace is opened too, but not one that is being opened already (A lists B lists A)
    const here = pathKey(path);
    if (this.workspacesOpening.includes(here)) {
      this.hooks.flash(`${baseName(path)} lists a workspace that is already being opened, so it was not opened again.`, 8000);
      return;
    }
    if (!this.workspacesOpening.length) { this.listedNotOpened = false; this.workspacesDone.clear(); this.listedDone.clear(); }
    // (nor one opened already, listed again, which is not the same as one opened again by hand: its files are open, and many lists of lists would read them over and over)
    const done = listedBy && this.workspacesDone.get(here);
    if (done) { listedBy.shown = done.shown; return; }
    const mine: Listing = listedBy ?? { shown: null };
    this.workspacesDone.set(here, mine);
    this.workspacesOpening.push(here);
    try { await this.quietly(() => this.openWorkspaceFiles(text, path, into, mine, !!listedBy)); } finally {
      this.workspacesOpening.splice(this.workspacesOpening.indexOf(here), 1);
      // (nothing of them is needed once the outermost is open, and closed tabs would be kept by it)
      if (!this.workspacesOpening.length) { this.workspacesDone.clear(); this.listedDone.clear(); }
    }
  }
  /** The workspaces being opened now, outermost first (where each came from). */
  private workspacesOpening: string[] = [];
  /** The workspaces opened since the outermost one began, each with the tab it was showing. */
  private workspacesDone = new Map<string, Listing>();
  /** The other files opened since then, each with its tab (null: none): one listed again, as a picture listed a thousand times, is not opened again. */
  private listedDone = new Map<string, Tab | null>();
  /** Files listed by the workspace being opened, or by one it lists, were not opened: left closed (on another computer), not found, or not readable. */
  private listedNotOpened = false;
  /**
   * How many links in files the app is following now (a count, so two followed at once each
   * keep it set until both are done). While any is, a workspace opened from one: the
   * files it lists on any other computer, its own too, are read only once the person says yes, as the link's own
   * file is (links-ui.ts), since the link and the workspace may come from anyone.
   */
  fromLink = 0;

  private async openWorkspaceFiles(text: string, path: string, into: Tab[], mine: Listing, isListed: boolean): Promise<void> {
    let list;
    try {
      list = parseWorkspace(text);
    } catch (e) {
      // (listed by another workspace, which then keeps it on its list)
      this.listedNotOpened = true;
      await showError(`Could not open ${baseName(path)}: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    const folder = folderOf(path);
    const opened: (Tab | null)[] = [];
    const missing: string[] = [];
    // (files on another computer than the workspace's own are asked about once, and left closed on No, but not for
    // a workspace the person saved here. Opened from a link: those on any other computer, whoever saved it)
    const listed = [...new Set(list.tabs.map((e) => resolveIn(folder, e.file)))].filter((f) => !samePath(f, path));
    const far = this.fromLink > 0 ? await onOtherComputerThan('', listed) : isOwnWorkspace(path, text) ? [] : await onOtherComputerThan(path, listed);
    const farSet = new Set(far);
    const one = far.length === 1;
    const farOk = !far.length || await askOpen(one ? 'Open This File?' : 'Open These Files?', `${shownPath(baseName(path))} lists ${one ? 'a file' : 'files'} on another computer on the network:\n\n${far.slice(0, 5).map(shownPath).join('\n')}${far.length > 5 ? `\n…and ${far.length - 5} more` : ''}\n\nOpen ${one ? 'it' : 'them'}? Only open files you trust, from computers you trust.`);
    // (not one a link opened: a yes there is for that link alone)
    if (far.length && farOk && this.fromLink === 0) rememberOwnWorkspace(path, text);
    const leftClosed: string[] = [], failed: string[] = [], copies: string[] = [];
    // Each file opens behind the tab showing, never coming to the front, so none is drawn,
    // recalculated or analyzed as it opens: only the tab the workspace was showing is, at the end. Each
    // goes after the one opened before it; a tab open already stays where it is.
    const spare = this.spareShowing(), spareChanges = spare?.changes ?? 0;
    const first = this.active, added = new Set<Tab>();
    let last: Tab | null = null;
    // (one listed by another workspace brings nothing to the front: it says which tab it was showing, and what
    // was beside it, for the one that lists it to show in its place)
    const inner = new Map<number, NonNullable<Listing['shown']>>();
    for (const [i, e] of list.tabs.entries()) {
      const full = resolveIn(folder, e.file);
      const key = extensionOf(baseName(full)) === WORKSPACE.extension ? null : pathKey(full);
      const again = key === null ? undefined : this.listedDone.get(key);
      if (again !== undefined) { opened.push(again); continue; }
      if (key !== null) this.listedDone.set(key, null);
      if (!farOk && farSet.has(full)) { leftClosed.push(e.file); opened.push(null); continue; }
      let bytes: Uint8Array;
      // (stamped before it is read, so a change written meanwhile is seen at the next save)
      const stamp = await stampOf({ kind: 'path', path: full });
      try {
        // (an SI project's file can be of many gigabytes, and is unpacked from where it is: not read here)
        if (this.opensByPath(full) && !(await pathExists(full))) throw new Error('not found');
        bytes = this.opensByPath(full) ? new Uint8Array(0) : await readPath(full);
      } catch {
        missing.push(e.file);
        opened.push(null);
        continue;
      }
      // (the file's own tab: one already open may be a canvas beside a document, which shows instead)
      const got: Tab[] = [], listing: Listing = { shown: null };
      const ok = await this.openBytes(bytes, baseName(full), { kind: 'path', path: full }, baseName(full), stamp, { behind: true, into: got, listedBy: listing });
      if (!ok) failed.push(e.file);
      if (listing.shown) inner.set(i, listing.shown);
      const tabAt = (p: string): Tab | null => this.tabs.find((t) => t.ref.kind === 'path' && samePath(t.ref.path, p)) ?? null;
      let own = ok ? tabAt(full) : null;
      // (open through another path, a link to it or the reverse: that tab is the file)
      if (ok && !own) { const at = await this.openedAs(full); if (at !== null) own = tabAt(at); }
      // (opened, but no tab is the file: a damaged drawing's "(Recovered)" copy. A workspace has no tab
      // of its own: the files it lists are counted as it is opened)
      if (ok && !own && extensionOf(baseName(full)) !== WORKSPACE.extension) copies.push(e.file);
      opened.push(own);
      if (key !== null) this.listedDone.set(key, own);
      // (only the tabs made for this file, in their order, and still open: the person may open and close others meanwhile)
      const made = this.tabs.filter((t) => got.includes(t));
      for (const t of made) { added.add(t); into.push(t); }
      if (last && made.length && this.tabs.includes(last)) {
        for (const t of made) this.tabs.splice(this.tabs.indexOf(t), 1);
        this.tabs.splice(this.tabs.indexOf(last) + 1, 0, ...made);
      }
      last = made.at(-1) ?? last;
    }
    // the split screen (the first one listed: workspaces saved before split screen could list one per
    // document, sheet or deck, each with a canvas on its right), then the tab that was showing.
    // Only tabs still open: the person may have closed some while the others were read
    const n = new Set(opened.filter((t) => t)).size;
    opened.forEach((t, i) => { if (t && !this.tabs.includes(t)) opened[i] = null; });
    for (const t of added) if (!this.tabs.includes(t)) added.delete(t);
    if (last && !this.tabs.includes(last)) last = this.tabs.filter((t) => added.has(t)).at(-1) ?? null;
    for (const [i, s] of inner) if (!this.tabs.includes(s.show)) inner.delete(i);
    const from = opened[list.active] ? undefined : inner.get(list.active) ?? (opened.some((t) => t) ? undefined : [...inner.values()][0]);
    const show = from?.show ?? opened[list.active] ?? opened.find((t) => t);
    let pair: SplitPair<Tab> | null = from?.pair ?? null;
    list.tabs.forEach((e, i) => {
      const t = opened[i], p = e.beside !== undefined ? opened[e.beside] : null;
      // (the one with the tab that was showing, if there were several)
      if (t && p && t !== p && (!pair || ((t === show || p === show) && pair.left !== show && pair.right !== show))) pair = { left: t, right: p };
    });
    mine.shown = show ? { show, pair } : null;
    if (!isListed) this.showOpened(show, pair, last, first, added, spare && !opened.includes(spare) ? spare : null, spareChanges);
    // (with files it lists not opened, here or in a workspace it lists, it is not the one Save Workspace
    // writes back to: that would take them off its list. Save Workspace asks for a place instead)
    if (leftClosed.length || missing.length || failed.length || copies.length) this.listedNotOpened = true;
    this.workspacePath = this.listedNotOpened ? null : path;
    this.partWorkspace = this.listedNotOpened ? path : null;
    this.hooks.remember?.(path);
    this.hooks.flash(`Opened workspace ${baseName(path)}: ${n} file${n === 1 ? '' : 's'}.` + (missing.length ? ` Not found: ${missing.join(', ')}.` : '') + (leftClosed.length ? ` Not opened (on another computer): ${leftClosed.join(', ')}.` : '') + (failed.length ? ` Could not be opened: ${failed.join(', ')}.` : '') + (copies.length ? ` Not opened as the file itself: ${copies.join(', ')}.` : '') + (this.listedNotOpened ? ` Save Workspace asks where to save and offers another name, so that ${baseName(path)} keeps its list.` : ''), this.listedNotOpened ? 15000 : 4000);
  }

  /**
   * Bring a workspace's tab to the front once its files are open: `show`, with `pair` side by side;
   * else `last`, the last of the tabs `added`, when `first` still shows. `spare`: the untouched
   * drawing (with `spareChanges` then) that gives its place to them.
   */
  private showOpened(show: Tab | null | undefined, pair: SplitPair<Tab> | null, last: Tab | null, first: Tab, added: ReadonlySet<Tab>, spare: Tab | null, spareChanges: number): void {
    // (a structure for a cell or figure is being drawn where the split screen's canvas goes: the tabs stay behind it, as switching would put it into that canvas)
    if (this.aside) {
      if (added.size) this.hooks.flash('The files are open in tabs behind the structure being drawn.');
      return;
    }
    const showing = this.active;
    if (pair) this.setSplit(pair);
    // (a drawing opened now starts on Select, as any opened file does; one of the split shows beside its tab)
    if (show) this.activate(show, added.has(show) && !this.besideOf(show));
    // (only copies that aren't their files, as a damaged drawing opened anyway: the last of them)
    else if (last && this.active === first) this.activate(last, true);
    // (the tab showing already is not entered again by activate: the window still has to fit the drawing that came in beside it)
    if (pair && show && show === showing) this.hooks.enter(show, false);
    // (an untouched new drawing gives its place to the files opened: with every file open already, it stays)
    if (spare && added.size) this.dropUntouched(spare, spareChanges);
  }
}
