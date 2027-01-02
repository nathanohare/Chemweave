// Sheet mode: the grid with Excel's ribbon, formula bar and keys, plus chemistry. A structure
// can be drawn or pasted into any cell; property columns work out formula, MW, HRMS m/z and the
// rest from the structures beside them; tables sort and filter by any column, by a property or
// by a part of a structure drawn as a query. The panel on the right shows what the selected
// cell holds and how its value was worked out.

import { focusWhenShown } from './focus-shown';
import { commandRun } from '../last-commands';
import { cssEscape, tickMenuItems } from './escape';
import { buttonFor, under } from './command-button';
import { copyTurnNow } from '../io/clipboard';
import { clipboardChemistryText } from '../chem/text-molfile';
import { closeOutside, dismissPopupMenu } from './popup-menu';
import { paletteRows } from './palette-ui';
import { SheetView, type SheetPlace, colShut, rowShut, popupMenu, selectionName, CELL_SIZE, MAX_BLOCK_CELLS, textPad } from './sheet-view';
import { ACTUAL_ICON, statusZoom, type StatusZoom } from './status-zoom';
import { showContextMenu, type MenuItem } from './context-menu';
import { soundContents } from '../io/clip-check';
import { isFromColumn, markFromColumn, Workbook, Sheet, Structure, CellStyle, CellBlock, Cell, Condition, CompareOp, makeStructure, growToMerges, shownBorders, moveFits, filterConditionError, copyRange, valueInput, type SortMade } from '../sheet/workbook';
import { printedCells } from '../sheet/print-range';
import { pivotAt } from '../sheet/pivot-sheet';
import { Range, MAX_ROWS, MAX_COLS, fitsOnSheet, colName, colIndex, cellName, rangeName, typedRange, parseCellRef, keyOf, rowOf, colOf, inRange, rangesOverlap, SHIFT_OFF_SHEET } from '../sheet/refs';
import { oneBreaks, showsChem, turnedLine } from '../sheet/cell-text';
import { cellTextHtml } from '../sheet/cell-html';
import { canHoldRuns, looksOf, runsFrom, runsOf, typedText } from '../sheet/rich-text';
import { chargeDigitEdits, chargeNote } from '../text/charge-digits';
import { fillReagentTable } from '../sheet/reagents';
import { unitPrefs } from '../sheet/template-units';
import { smilesCandidate, smilesPrefs, writtenAsSmiles } from '../sheet/smiles-cells';
import { shiftFormula } from '../sheet/formula';
import { calculatedIn, cellHoldsContent, contentOf, mergedAcross, calculatedAt } from '../sheet/cell-holds';
import { openShownGroups } from '../sheet/outline';
import { inTheWay } from '../sheet/placement';
import { MAX_CELLS, cutShort, deleteCount, lastLine, lineAreas, selectedLines, sizeLines, usedPart } from './sheet-lines';
import { PROPERTIES, MolProps, propertyValue } from '../sheet/properties';
import { FORMATS, changeDecimals, describeFormat, formatValue, TOO_LARGE } from '../sheet/numfmt';
import { filterText, filterTest } from '../sheet/filter-value';
import { UNITS, unitFormat } from '../sheet/units';
import { isEngineMessage } from '../chem/client';
import { isError, CellError, ChemistryEngineError, Value, readTyped } from '../sheet/values';
import { readDateTime } from '../sheet/dates';
import { anyElement, holdsCompound, isotopeCell, listedPeaks, noAtoms, readsAsFormula, type IsotopeSource } from '../sheet/isotopes';
import { isotopeTable, ISOTOPE_CHARTS, type IsotopeChartKind } from '../sheet/isotope-table';
import { COMMON_ADDUCTS } from '../chem/hrms';
import { hasWildcard } from '../chem/formula';
import { toDelimited } from '../sheet/csv';
import { SheetChem } from '../sheet/sheet-chem';
import { isBlankDrawing, shownStructure, structureMolfile, structurePrint } from '../sheet/structure-doc';
import { textOfDrawing } from '../sheet/drawing-text';
import { pastedBlock } from '../sheet/raised-text';
import { StructurePictures } from './structure-pictures';
import { canvasPngUrl } from '../render/canvas-url';
import { askProperties, PropertyChoice, type HammettChoice, type HammettColumn, type HammettSetup, type PropertyAnswer } from './property-dialog';
import { attachRefs, refAtoms, refLabel, refMarks } from '../sheet/hammett-refs';
import { ask } from './ask';
import { addInfo, infoIcon } from './info-tip';
import { whyAway } from './sheet-away';
import { SheetFormatting } from './sheet-format-ui';
import { ChartGallery } from './chart-gallery';
import { SheetCharts } from './sheet-chart-ui';
import { pickedCells } from './picked-cells';
import { DASH_CHART_KINDS } from './dashboard-ui';
import { SheetNotes } from './sheet-notes-ui';
import { SheetValidation } from './sheet-validation-ui';
import { rowCount, SheetData, rowsShow } from './sheet-data-ui';
import { pickBlock } from '../sheet/block-pick';
import { tableNames } from '../sheet/query-sheet';
import { nameProblem } from '../sheet/names';
import { cellMarks, type SparkLimitsKept } from '../sheet/print-marks';
import { blockHasStructure, fillsOnSpill, spillText, structureOnSpill, type SpillHit } from '../sheet/spill-guard';
import { blockExtras, pasteExtras } from '../sheet/paste-extras';
import { blockHolds, coveredMerges, pasteSpecial, goToSpecial, aboveTable, SORT_ABOVE, SORT_MERGED, underMergeText, type PasteSpecialOptions, type SpecialKind } from '../sheet/data-tools';
import { SheetFormulas } from './sheet-formulas-ui';
import { SheetAnalysis } from './sheet-analysis-ui';
import { SheetPivots } from './sheet-pivot-ui';
import { SheetQueries } from './sheet-query-ui';
import { SheetCompounds } from './sheet-compound-ui';
import { CATEGORIES, type Category } from '../sheet/fn-help';
import { askLink, followLink, linkMenuLines, type LinkPlace } from './links-ui';
import { LINK_COLOUR, cellLink, cellOfLink, describeLink } from '../links';
import { describeValidation, KIND_NAMES } from '../sheet/validation';
import { type ChartKind } from '../sheet/chart';
import { DashboardUi } from './dashboard-ui';
import { chosenCells } from '../sheet/text-run';
import { printSheet, pagesPrinted, PrintedSheet, cropSheetPictures, objectsPrinted, onPrintedPage, type CutObjects, type SheetPrintDeps } from './sheet-print';
import type { ReadPixels } from '../render/emf';
import { SheetObjects } from './sheet-objects-ui';
import type { IssuePlace } from '../accessibility';
import { SheetPage } from './sheet-page-ui';
import { TILE_NAMES } from '../sheet/dashboard';
import type { TableDef } from '../sheet/table-styles';
import { Doc, type Contents, type TextRun } from '../model';
import { addQueryCounts, queryNoteText, type QueryCounts } from '../io/chem-formats';
import { ACS_1996, type DocStyle } from '../style';
import type { Tab } from '../workspace';
import { paintCells, type RunLook } from '../format-painter';
import { cellFavoriteLook, favoriteCellLook, favoriteFill, type FavoriteLook } from '../favorites';
import { objectLook, type SheetObject } from '../sheet/sheet-objects';
import { isSheetInk, recolorSheetInk, sheetInkLine, sheetInkLook, sheetInkOf, turnedInk, type SheetInk } from '../sheet/sheet-ink';
import { PageInk, type InkPens } from './page-ink';
import { drawThings, type InkThing } from '../ai/ink-draw';
import { SheetLook, themeColourGrid } from './sheet-look-ui';
import { SheetOutline } from './sheet-outline-ui';
import { SheetSparklines } from './sheet-sparkline-ui';
import { SheetViews, formulaBarPrefs } from './sheet-views-ui';
import type { SparkKind } from '../sheet/sparklines';
import { themeOf } from '../sheet/themes';
import { cssFamily, safeColor } from '../render/css-string';
import { SHEET_PAPERS, type PaperName } from '../sheet/page-setup';
import { defaultPaper } from '../print-layout';
import { paintCanRun } from './can-run';
import { SheetCanRun, SHEET_REASONS, structureColumns, CAN_RUN_CHECKS } from '../sheet/can-run';
import { NOTHING_TO_COPY } from '../editor/can-run';
import { typedSize, installFontGroups } from './font-group';
import { stepSize } from '../text/format';
import { askStructureFromName } from './structure-from-name';
import { COPY_MARK, copiedCellsWereText, rememberCopiedCells, type CopiedCells } from '../io/table-clip';
import { trimEndNewlines } from '../text/space-runs';


/** The most SMILES strings drawn from one paste. */
const PASTED_SMILES_MAX = 500;

/** The most values a filter's list shows (the others are still counted in what it lets through). */
const FILTER_LIST_MAX = 1000;

/** The header of each Hammett column (σm and σp show their m and p as italic subscripts). */
const HAMMETT_HEADS: Record<HammettColumn, string> = { group: 'Group', sigma: 'σ', F: 'F', R: 'R', sm: 'σm', sp: 'σp' };

/** Where a structure pasted into the spreadsheet would go: the workbook, the sheet and the cell, followed while rows and columns go in or out until `stop`. */
export interface PasteSpot { book: Workbook | null; sheet: Sheet | null; r: number; c: number; place?: ReturnType<Sheet['follow']>; stop(): void }

/** What a paste found on the clipboard, as far as a sheet cares. */
export interface ClipboardCells {
  /** Cells copied in this app (as JSON). */
  own?: string;
  /** A drawing (from ChemDraw or a drawing here). */
  drawing?: Contents;
  /** What the paste says about the drawing (a ChemDraw copy's element lists, read as plain labels or atoms). */
  drawingNote?: string;
  /** Plain text (tab-separated from Excel). */
  text?: string;
  /** The clipboard's HTML, when its text has a number that could be raised or lowered in part (see raised-text.ts). */
  html?: string;
  /** Set when this clipboard holds our own cells whenever they were the last thing copied, and holds none: another program has put this there. */
  foreign?: boolean;
  /** The mark of the copy made here that the clipboard's HTML carries (see COPY_MARK), when it was read for it. */
  copyId?: string;
  /** The clipboard has no HTML at all beside its text: a copy made here puts its table there too, unless the browser refused it (writeCells). */
  noHtml?: boolean;
  picture?: boolean;
}

export interface SheetModeHost {
  flash(msg: string, ms?: number): void;
  /** The Draw tab's pens. */
  ink?: InkPens;
  /** Open the drawing tools on a structure (null to draw a new one). `done` gets the drawing, or null when cancelled. */
  /** `search`: a structure to look for, which goes in no cell. */
  editStructure(contents: Contents | null, title: string, done: (c: Contents | null) => void, search?: boolean): void;
  /** A key the sheet doesn't use itself (menu commands, hotkeys). True when it did something. */
  key(e: KeyboardEvent): boolean;
  /** A ribbon command the sheet doesn't run itself (Format Painter, Insert Symbol: the same in every mode). */
  command?(name: string): boolean;
  /** The workbook changed (for the unsaved mark on the tab): the one showing, or `book` when given. */
  changed(book?: Workbook): void;
  /** Whether the workbook is still open in a tab (for work that finishes after an await). */
  isOpen(book: Workbook): boolean;
  /** Bring a tab to the front; the answer brings back the one that showed (null: it was closed). */
  showTab?(tab: Tab): (() => void) | null;
  /** A polymer's SMILES, which says which atoms repeat; undefined for a structure that isn't one, null for one that can't be written. Rejects when the chemistry engine gives no answer. */
  polymerSmiles?(c: Contents, style: DocStyle): Promise<string | null | undefined>;
  /** A name or SMILES as a drawing in this style (`smilesOnly`: SMILES or a molfile, never read as a name). */
  /** `query`: the atom lists and query bonds the reading found, with their note (one of `notes`), for a column to add up. */
  toStructure(text: string, style: DocStyle, smilesOnly?: boolean): Promise<{ contents: Contents; notes: string[]; query?: { counts: QueryCounts; note: string } } | { error: string }>;
  /** Put cells on the clipboard: our own copy, tab-separated text and an HTML table. */
  writeCells(own: string, text: string, html: string): Promise<void | 'text'>;
  /** Put one structure on the clipboard as a drawing (for ChemDraw, Word and PowerPoint). */
  copyStructure(contents: Contents, style: DocStyle): Promise<string>;
  /** Read the clipboard for a paste (from the paste event in a browser). */
  readCells(e: ClipboardEvent | null, markNeeded?: boolean): Promise<ClipboardCells>;
  /** Before drawings from elsewhere go into cells, taking the place of those in the cells `replaced` ("Sheet1!B4"): whether their compound labels are free, or the person goes on all the same. */
  labelsAllow?(contents: Contents[], what: 'pasted' | 'inserted', replaced: ReadonlySet<string>): Promise<boolean>;
  /** Ask for the name put on notes and comments (true when one was given). */
  askName(): Promise<boolean>;
  /** Ask for a picture file (Insert > Pictures). */
  pickPicture?(): Promise<{ bytes: Uint8Array; mime: string; name: string } | null>;
  /** File > Print, for the Print button in Print Preview. */
  print?(): void;
  /** Open the side panel, when it is folded away, with the Cell section showing (before one of its boxes is given the keys). */
  openPanel?(): void;
}

const OWN_KIND = 'chem-illustrator-cells';
/** The cells of a range by their place, to tell later whether they are still the same ones there (a changed cell is a new object). */
const cellsIn = (s: Sheet, r: Range): Map<number, Cell> => new Map(s.keysIn(r).flatMap((k) => { const c = s.cells.get(k); return c ? [[k, c] as const] : []; }));
const sameCells = (a: Map<number, Cell>, b: Map<number, Cell>): boolean => a.size === b.size && [...a].every(([k, c]) => b.get(k) === c);

let copyCount = 0;

const n2 = (x: number): number => Math.round(x * 100) / 100;


/** Standard text and fill colours (Office's theme row and standard colours, close enough for science). */
const COLOURS = ['#000000', '#7f7f7f', '#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0',
  '#ffffff', '#d9d9d9', '#f2dcdb', '#fde9d9', '#fff2cc', '#ffffcc', '#ebf1de', '#e2efda', '#ddebf7', '#dce6f1', '#d9e1f2', '#e4dfec'];

/** Whether two history marks (Workbook.historyMark) are the same: nothing was edited, undone or redone between them. */
const sameMark = (a: Workbook['historyMark'], b: Workbook['historyMark']): boolean => a[0] === b[0] && a[1] === b[1];

export class SheetMode {
  readonly view: SheetView;
  readonly chem: SheetChem;
  readonly pictures: StructurePictures;
  tab: Tab | null = null;
  private nameBox: HTMLInputElement;
  private bar: HTMLTextAreaElement;
  private panel: HTMLElement;
  private panelTitle: HTMLElement;
  private ribbon: HTMLElement;
  private panelQueued = false;
  private panelPressed = false;
  private panelLate = false;
  /** Conditional formatting and tables. */
  readonly formatting: SheetFormatting;
  /** Charts on the sheets. */
  readonly charts: SheetCharts;
  /** Insert > All Charts: every kind drawn from the selection. */
  private chartGallery: ChartGallery;
  /** Dashboard sheets: adding tiles, their menus and settings. */
  readonly dashUi: DashboardUi;
  /** Notes and comments on cells. */
  readonly notes: SheetNotes;
  /** Data validation: the window, drop-downs and alerts. */
  readonly validation: SheetValidation;
  /** Find and Replace, Go To Special, Series, Paste Special, Text to Columns, Remove Duplicates, Flash Fill, Sort, Advanced Filter, Freeze Panes and Split. */
  readonly data: SheetData;
  /** Pictures, shapes and text boxes over the cells. */
  readonly objects: SheetObjects;
  /** The Page Layout tab: page setup, print area, breaks, headers and footers. */
  readonly page: SheetPage;
  /** The Formulas tab: Insert Function and the defined names. */
  readonly formulas: SheetFormulas;
  readonly analysis: SheetAnalysis;
  readonly pivots: SheetPivots;
  /** Data > Get Data: queries and the Query Editor. */
  readonly queries: SheetQueries;
  /** Data > Data Types > Compound. */
  readonly compounds: SheetCompounds;
  /** Fonts, orientation, indents, cell styles and themes. */
  readonly look: SheetLook;
  /** Group, Ungroup, Subtotal and the outline's buttons. */
  readonly outline: SheetOutline;
  readonly sparks: SheetSparklines;
  /** Normal, Page Layout and Page Break Preview; gridlines, headings, the formula bar; Custom Views. */
  readonly views: SheetViews;
  /** The sparkline group the Sparkline tab was last brought forward for. */
  private sparkShown: number | null = null;
  /** The chart the panel and Chart tab showed last (the tab opens when a chart is first picked). */
  private chartShown: number | null = null;
  /** The PivotTable the ribbon last brought its tab forward for. */
  private pivotShown: number | null = null;
  /** The dashboard sheet the ribbon was last set up for. */
  private dashShown: Sheet | null = null;
  /** The last cells copied here: pasting the same text back uses these (formulas, structures and formats kept). */
  /** `edits`: the workbook's count of changes when it was copied (a change since ends a cut). */
  private clip: { text: string; own: string; id: string; block: CellBlock; sheet: Sheet; range: Range; cut: boolean; cells: Map<number, Cell>; edits: number; sort: SortMade | null; /** The browser could put only the text on the clipboard: there is no table of ours there to know it by. */ textOnly?: boolean } | null = null;
  /** Why commands cannot run here, the costly answers kept until the sheet or selection changes. */
  readonly canRun = new SheetCanRun();

  constructor(private host: SheetModeHost, chem: SheetChem) {
    // the shared Font group in the ribbon (done once for the page; main.ts usually has already)
    installFontGroups();
    this.chem = chem;
    this.pictures = new StructurePictures(() => this.book?.drawingStyle);
    const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
    this.nameBox = $('#sh-name');
    this.bar = $('#sh-formula');
    this.panel = $('#cell-body');
    this.panel.addEventListener('pointerdown', () => {
      this.panelPressed = true;
      const up = () => {
        window.removeEventListener('pointerup', up, true);
        window.removeEventListener('pointercancel', up, true);
        // (the click comes after this)
        setTimeout(() => { this.panelPressed = false; if (this.panelLate) { this.panelLate = false; this.schedulePanel(); } }, 0);
      };
      window.addEventListener('pointerup', up, true);
      window.addEventListener('pointercancel', up, true);
    }, true);
    this.panelTitle = $('#cell-name');
    this.ribbon = $('#sheet-ribbon');
    // the pointer resting on a ribbon button: a check that needs the whole table is made now (G5-28)
    this.ribbon.addEventListener('pointerover', (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>('button[data-sh]');
      if (b?.dataset.sh === 'property-column') paintCanRun([b], 'sh', (n) => this.cannotRun(n));
    });
    this.view = new SheetView($('#sheet-host'), {
      structureBox: (s) => this.pictures.box(s),
      structureBitmap: (s, scale) => this.pictures.bitmap(s, Math.abs(scale), scale < 0),
      editStructure: (r, c) => this.drawStructure(r, c),
      key: (e) => this.outlineKey(e) || this.host.key(e),
      headerFooter: () => void this.page.headerFooter(),
      fileName: () => this.tab?.name ?? '',
      cut: () => this.run('cut'),
      f3: (e) => this.f3(e),
      changed: () => this.selectionChanged(),
      contextMenu: (x, y, where) => (where === 'chart' ? this.charts.contextMenu(x, y) : where === 'tile' ? this.dashUi.contextMenu(x, y) : where === 'object' ? this.objects.contextMenu(x, y) : this.contextMenu(x, y, where)),
      editObject: (id) => {
        const o = this.view.sheet?.objects.find((x) => x.id === id);
        if (o?.kind === 'picture' || o?.shape === 'line' || o?.shape === 'arrow') void this.objects.format(o);
        else this.objects.editText(id);
      },
      typeInObject: (id, key) => { const o = this.view.sheet?.objects.find((x) => x.id === id); return !!o && this.objects.typeInto(o, key); },
      editChart: () => { this.showRibbonTab('chart'); this.renderPanel(); this.charts.focusPanel(); },
      openTile: (t) => {
        if (t.kind === 'chart') { this.dashUi.bindChart(t.id); this.showRibbonTab('chart'); }
        this.renderPanel();
        this.dashUi.focusPanel();
      },
      filterMenu: (col, at) => this.filterMenu(col, at),
      flash: (m, ms) => this.host.flash(m, ms),
      typing: (text) => this.typing(text),
      hoverNote: (cell, box) => this.notes.hover(cell, box),
      drawn: () => this.notes.layout(),
      dropDown: (r, c, at) => this.validation.dropDown(r, c, at),
      invalid: (rule, text) => this.validation.alert(rule, text),
      holdTab: () => { const t = this.tab; return () => (t && this.host.showTab?.(t)) ?? null; },
      typed: (r, c, text) => void this.typedStructure(r, c, text),
      cancelCopy: (cutOnly) => { if (!cutOnly || this.clip?.cut) this.clip = null; },
    });
    chem.onAnswers = () => {
      const wb = this.book;
      if (!wb) return;
      wb.recalc();
      this.view.refresh();
      this.refreshBar();
      this.schedulePanel();
    };
    this.formatting = new SheetFormatting({
      view: this.view,
      edit: (label, fn, on) => this.editOn(label, fn, on),
      flash: (m, ms) => this.host.flash(m, ms),
      isOpen: (book) => this.host.isOpen(book),
    });
    this.charts = new SheetCharts({
      view: this.view,
      edit: (label, fn) => this.edit(label, fn),
      flash: (m, ms) => this.host.flash(m, ms),
      openPanel: () => this.host.openPanel?.(),
      isOpen: (book) => this.host.isOpen(book),
    });
    this.chartGallery = new ChartGallery(() => this.view, (k) => this.run(`chart-${k}`), (p) => {
      if (this.view.sheet?.dashboard) { this.host.flash('Insert a chart template on a sheet: a dashboard shows charts of data kept on a sheet.', 5000); return; }
      this.charts.insertPreset(p);
    });
    this.notes = new SheetNotes({
      view: this.view,
      edit: (label, fn) => this.edit(label, fn),
      flash: (m, ms) => this.host.flash(m, ms),
      askName: () => this.host.askName(),
      editSheet: (s, label, fn, at) => { this.editSheet(s, label, fn, at, true); },
    });
    this.validation = new SheetValidation({
      view: this.view,
      edit: (label, fn) => this.edit(label, fn),
      flash: (m, ms) => this.host.flash(m, ms),
    });
    this.data = new SheetData({
      view: this.view,
      edit: (label, fn, after) => this.edit(label, fn, after),
      flash: (m, ms) => this.host.flash(m, ms),
      table: () => (this.view.sheet ? this.tableAt() : null),
      goTo: (text) => this.goTo(text),
      pasteSpecial: (o) => void this.pasteWith(o),
      undo: () => this.undo(),
      redo: () => this.redo(),
      isOpen: (book) => this.host.isOpen(book),
      sortReady: (s, by) => this.sortReady(s, by),
    });
    this.objects = new SheetObjects({
      view: this.view,
      edit: (label, fn) => this.edit(label, fn),
      flash: (m, ms) => this.host.flash(m, ms),
      pickPicture: () => this.host.pickPicture?.() ?? Promise.resolve(null),
      isOpen: (book) => this.host.isOpen(book),
    });
    this.page = new SheetPage({
      view: this.view,
      edit: (label, fn, on) => this.editOn(label, fn, on),
      flash: (m, ms) => this.host.flash(m, ms),
    });
    this.formulas = new SheetFormulas({
      view: this.view,
      edit: (label, fn) => this.edit(label, fn),
      isOpen: (book) => this.host.isOpen(book),
      flash: (m, ms) => this.host.flash(m, ms),
    });
    this.analysis = new SheetAnalysis({
      view: this.view,
      edit: (label, fn) => this.edit(label, fn),
      editSheet: (s, label, fn, sel, keepTyping) => this.editSheet(s, label, fn, sel, keepTyping),
      flash: (m, ms) => this.host.flash(m, ms),
    });
    this.pivots = new SheetPivots({ view: this.view, flash: (m, ms) => this.host.flash(m, ms), isOpen: (book) => this.host.isOpen(book) });
    this.queries = new SheetQueries({ view: this.view, flash: (m, ms) => this.host.flash(m, ms), isOpen: (book) => this.host.isOpen(book) });
    this.compounds = new SheetCompounds({ view: this.view, flash: (m, ms) => this.host.flash(m, ms), edit: (label, fn) => this.edit(label, fn), editSheet: (s, label, fn) => this.editSheet(s, label, fn) });
    const basic = { view: this.view, edit: (label: string, fn: (s: Sheet) => void, on?: SheetPlace): boolean => this.editOn(label, fn, on), flash: (m: string, ms?: number) => this.host.flash(m, ms), isOpen: (book: Workbook) => this.host.isOpen(book) };
    this.look = new SheetLook(basic);
    this.outline = new SheetOutline({ ...basic, edit: (label, fn, after) => this.edit(label, fn, after), editSheet: (s, label, fn, sel) => this.editSheet(s, label, fn, sel), table: (at) => (this.view.sheet ? this.tableAt(at) : null) });
    this.sparks = new SheetSparklines(basic);
    this.views = new SheetViews({ ...basic, formulaBar: () => { this.showFormulaBar(); this.showRibbonState(); } });
    this.dashUi = new DashboardUi({ view: this.view, charts: this.charts, flash: (m, ms) => this.host.flash(m, ms), openPanel: () => this.host.openPanel?.() });
    this.wireFormulaBar();
    this.wireRibbon();
    if (this.host.ink) this.pageInk = this.inkOn(this.host.ink);
  }

  /** The Draw tab's tools on the cells. */
  pageInk: PageInk | null = null;

  /** Whether the sheet can be drawn on (a dashboard is made of tiles). */
  canInk(): boolean { return !!this.view.sheet && !this.view.sheet.dashboard; }

  private inkOn(pens: InkPens): PageInk {
    const v = this.view, PT = 0.75;
    // (a line is measured in the pane it starts in, frozen or scrolled, all the way)
    let pane: number | undefined, drawnIn = pane;
    const inks = (ids: number[], label: string, change: (o: SheetInk) => SheetObject | null) => {
      const which = new Set(ids);
      v.setObjects(label, (list) => list.flatMap((o) => { if (!which.has(o.id) || !isSheetInk(o)) return [o]; const got = change(o); return got ? [got] : []; }));
    };
    const at = (x: number, y: number) => v.anchorAt(x * v.zoom, y * v.zoom);
    return new PageInk({
      el: v.scroller,
      ready: () => this.canInk(),
      page: () => v.sheet,
      waiting: () => !!v.painter,
      begin: (x, y, tool) => { v.commitEdit(); v.pickObject(null); v.focus(); pane = tool === 'eraser' ? undefined : v.paneAt(x, y); },
      on: (x, y) => v.onCells(x, y),
      pane: (x, y) => String(v.paneAt(x, y)),
      toPage: (x, y) => { const p = v.sheetPoint(x, y, pane); return { x: p.x * PT, y: p.y * PT }; },
      toClient: (p) => v.windowPoint(p.x / PT, p.y / PT),
      scale: () => v.zoom / PT,
      lines: () => (v.sheet?.objects ?? []).filter(isSheetInk).map((o) => { const p = v.placeOf(o); return { id: o.id, width: sheetInkLine(o).width, pts: turnedInk(o).map((q) => ({ x: q.x + p.x * PT, y: q.y + p.y * PT })) }; }),
      add: (s, pasted) => {
        const got = s.flatMap((x) => sheetInkOf(x, at) ?? []);
        if (got.length) v.setObjects(pasted ? 'Paste Ink' : s[0].tool === 'highlighter' ? 'Highlighter' : 'Pen', (list) => [...list, ...got]);
        return got.map((o) => o.id);
      },
      snap: (stroke, look) => {
        const s = v.sheet, cells = s ? v.cellsUnder(stroke.map((p) => { const q = { x: p.x / PT, y: p.y / PT }; return drawnIn !== undefined ? v.pointSeen(q, drawnIn) : q; })) : [];
        return cells.length > 0 && this.edit('Fill Color', (sh) => { for (const a of cells) sh.patchStyle(a, { fill: look.color }); });
      },
      remove: (ids) => inks(ids, 'Erase Ink', () => null),
      move: (ids, dx, dy) => inks(ids, 'Move', (o) => ({ ...o, at: v.anchorMoved(o, dx / PT, dy / PT) })),
      recolor: (ids, patch) => inks(ids, patch.color ? 'Ink Color' : patch.width ? 'Ink Thickness' : 'Ink Transparency', (o) => recolorSheetInk(o, patch, (dx, dy) => v.anchorMoved(o, dx, dy))),
      lookOf: (id) => { const o = v.sheet?.objects.find((x) => x.id === id); return isSheetInk(o) ? sheetInkLook(o) : null; },
      preview: (p) => { if (!p) { drawnIn = pane; pane = undefined; } v.inkPreview = p; v.render(); },
      zoom: (k) => v.setZoom(v.zoom * k),
    }, pens);
  }

  /**
   * Convert Ink with AI: each structure in the cell under its ink, each text as that cell's text; where
   * that cell holds something or is hidden, the next empty one below. Nothing there is written over.
   * False when one has no cell to go to: then nothing is changed.
   */
  convertInk(things: InkThing[], ink: number[]): boolean {
    const v = this.view, s0 = v.sheet, gone = new Set(ink), cells: { row: number; col: number }[] = [];
    if (!s0 || !this.canInk()) return false;
    const z = v.zoom / 0.75, style = this.book!.drawingStyle;
    for (const { box } of things) {
      const { row, col } = v.anchorAt(((box.x1 + box.x2) / 2) * z, ((box.y1 + box.y2) / 2) * z), m = s0.mergeAt(row, col);
      let c = m?.c1 ?? col;
      while (c < MAX_COLS - 1 && colShut(s0, c)) c++; // bounded: MAX_COLS
      let r = m?.r1 ?? row;
      const taken = () => { const at = s0.cell(r, c), over = s0.mergeAt(r, c); return !!(rowShut(s0, r) || colShut(s0, c) || s0.dataTableAt(r, c) || pivotAt(s0, r, c) || at?.input || at?.structure || s0.defAt(r, c) || (s0.spillAt(r, c) && !s0.spillAt(r, c)!.blocked) || (over && (over.r1 !== r || over.c1 !== c)) || cells.some((q) => q.row === r && q.col === c)); };
      while (r < MAX_ROWS - 1 && taken()) r++; // bounded: MAX_ROWS
      if (taken()) return false;
      cells.push({ row: r, col: c });
    }
    if (!this.edit('Convert Ink', (s) => {
      things.forEach((thing, i) => {
        const { row: r, col: c } = cells[i], { item, molblock, contents: made } = thing;
        // (text changed by hand is still the cell's text while it is one line of text and nothing else)
        const only = made && made.captions.length === 1 && !made.atoms.length && !made.arrows.length && !made.shapes.length ? made.captions[0].runs.map((x) => x.text).join('') : null, one = only !== null && !only.trim().includes('\n') ? only.trim() : null;
        const text = made ? one : item.kind === 'text' ? item.text : null;
        // (a number is a number; what the sheet would take for a formula or a date, such as compound 1-2, is kept as written)
        // (and read as typing is, in the unit of the column's heading and the cell's own format)
        if (text !== null) s.typeInput(r, c, text.startsWith("'") || readTyped(text).formula !== undefined || readDateTime(text.trim(), true) ? `'${text}` : text);
        else if (made || (item.kind === 'structure' && molblock)) {
          const doc = new Doc();
          doc.style = { ...style };
          doc.edit('Read', () => { drawThings(doc, [thing]); });
          s.setStructure(r, c, doc.contents());
        }
      });
      s.setObjects(s.objects.filter((o) => !gone.has(o.id)));
    })) return false;
    this.pageInk?.clear();
    if (cells.length) v.selectCell(cells[0].row, cells[0].col);
    return cells.length > 0;
  }

  /** The Draw tab's tool changed. */
  inkTool(): void { this.pageInk?.refresh(); }

  get book(): Workbook | null {
    return this.tab?.book ?? null;
  }

  // ---------------------------------------------------------------- showing a tab

  /** A sheet tab came to the front (or null: another kind of tab). */
  show(tab: Tab | null): void {
    if (this.tab && this.tab !== tab) this.leave();
    // a PivotTable's Fields window belongs to the sheet it was opened on
    if (!tab?.book) this.pivots.hideFields();
    if (this.tab !== tab) this.pageInk?.clear();
    this.tab = tab;
    const wb = tab?.book ?? null;
    if (wb) {
      wb.chem = this.chem;
      wb.onChange = () => {
        this.endStaleCut();
        this.view.refresh();
        this.pageInk?.update();
        this.host.changed();
        this.refreshBar();
        this.schedulePanel();
      };
      wb.recalc();
    }
    this.view.show(wb, (tab?.sheetState as ReturnType<SheetView['state']>) ?? null);
    if (wb) {
      this.selectionChanged();
      // (a box someone went to while the sheet was first drawn, as in the window of templates, keeps the keyboard)
      focusWhenShown(() => { if (this.tab === tab) this.view.focus(); });
    }
  }

  /** The workbook's drawing style changed: draw its structures again. */
  styleChanged(): void {
    this.pictures.clear();
    this.view.refresh();
  }

  /** A cell or formula bar value still being typed goes into the cell (before a save, or closing). */
  commitTyping(): void {
    if (!this.tab?.book) return;
    this.finishBoxes();
    this.view.commitEdit();
  }

  /** The boxes typed in over the grid put their text in: a shape's or text box's, a note's or comment's, a sheet tab's name. */
  private finishBoxes(): void {
    this.objects.commitTyping();
    this.notes.commitTyping();
    this.view.finishRename();
  }

  /** Whether typing is still held out of its cell by a data validation alert. */
  typingHeld(): boolean {
    return this.view.typingHeld;
  }

  /** Whether a cell is being typed in (in the cell or the formula bar). */
  typingCell(): boolean {
    return !!this.tab?.book && !!this.view.editing;
  }

  /** Before another tab shows: finish typing and keep the selection and scroll. */
  leave(): void {
    const t = this.tab;
    if (!t?.book) return;
    this.finishBoxes();
    this.chartGallery.close();
    this.view.commitEdit();
    t.sheetState = this.view.state();
    t.book.onChange = () => {};
  }

  focus(): void {
    this.view.focus();
  }

  // ---------------------------------------------------------------- formula bar and name box

  private wireFormulaBar(): void {
    const bar = this.bar;
    bar.addEventListener('focus', () => {
      const s = this.view.sheet;
      if (!s) return;
      const { r, c } = this.view.sel.active;
      if (s.cell(r, c)?.structure) { bar.blur(); this.host.flash('This cell holds a structure: double-click it to change the drawing.'); return; }
      // the greyed formula of a spilled cell belongs to its first cell: typing here puts in a new value
      if (bar.classList.contains('spilled')) { bar.value = ''; bar.classList.remove('spilled'); }
      this.view.beginFromBar();
    });
    bar.addEventListener('input', () => {
      this.view.setTyping(bar.value, bar.selectionStart ?? bar.value.length, bar.selectionEnd ?? bar.value.length);
      this.fitBar();
    });
    const syncBarSel = () => {
      if (this.view.editing) this.view.setTypingSelection(bar.selectionStart ?? bar.value.length, bar.selectionEnd ?? bar.value.length);
    };
    bar.addEventListener('mouseup', syncBarSel);
    bar.addEventListener('keyup', syncBarSel);
    bar.addEventListener('select', syncBarSel);
    bar.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // (Enter and Escape meant for an input method's word are its own)
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' && e.altKey) {
        e.preventDefault();
        const p = bar.selectionStart ?? bar.value.length;
        bar.value = bar.value.slice(0, p) + '\n' + bar.value.slice(bar.selectionEnd ?? p);
        bar.setSelectionRange(p + 1, p + 1);
        this.view.setTyping(bar.value, p + 1, p + 1);
        this.fitBar();
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); this.view.enterEdit(e); return; }
      if (e.key === 'Tab') { e.preventDefault(); this.view.commitEdit(0, e.shiftKey ? -1 : 1); return; }
      if (e.key === 'Escape') { e.preventDefault(); this.view.cancelEdit(); this.escapeCopy(); this.showActive(); this.view.focus(); }
    });
    const nb = this.nameBox;
    nb.addEventListener('focus', () => nb.select());
    nb.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.escapeCopy(); this.showActive(); this.view.focus(); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      this.goTo(nb.value.trim());
    });
    document.querySelector('#sh-fx')!.addEventListener('click', () => this.formulas.insertFunction());
  }

  /** The name box: go to a cell, a block or a sheet ("B5", "A1:C9", "Sheet2!A1", "Sheet2"). */
  private goTo(text: string): void {
    const wb = this.book;
    if (!wb || !text) return;
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(text);
    let sheetName = m ? (m[1] ?? m[2]).replace(/''/g, "'") : null;
    let ref = m ? m[3] : text;
    if (!m && wb.sheetNamed(text)) { sheetName = text; ref = 'A1'; }
    // (Data!Results: the name or the table Results as the sheet Data has it)
    const on = m ? wb.sheetNamed(sheetName!) : undefined;
    if ((!m || on) && !typedRange(m ? ref : text) && this.formulas.goToName(m ? ref : text, on)) return;
    if (sheetName !== null) {
      const i = wb.sheets.findIndex((s) => s.name.toLowerCase() === sheetName!.toLowerCase());
      if (i < 0) { this.host.flash(`There is no sheet called "${sheetName}".`); return; }
      if (!typedRange(ref)) { this.notThere(text); return; }
      this.view.goSheet(i);
      // (typing that broke its cell's rule keeps the sheet where it is until its alert is answered)
      if (this.view.sheet !== wb.sheets[i]) return;
    }
    const r = typedRange(ref);
    if (!r && !m && this.formulas.nameSelection(text)) { this.showActive(); return; }
    if (!r) { this.notThere(text); return; }
    this.view.select(r, { r: r.r1, c: r.c1 });
    this.view.focus();
  }

  /** What was typed in the Name Box names nothing: said, with the selection and the sheet as they were. */
  private notThere(text: string): void {
    this.host.flash(`"${text}" isn't a cell, a block of cells (for example B5 or A1:C9) or a name.`);
    this.showActive();
  }

  private fitBar(): void {
    const bar = this.bar;
    bar.style.height = 'auto';
    bar.style.height = `${Math.min(bar.scrollHeight, 96)}px`;
  }

  /** Typing in the cell changed (null: it ended). */
  private typing(text: string | null): void {
    if (text === null) { this.showActive(); return; }
    // (also while the bar has the focus, when a cell clicked put its address in: what was typed in the bar is the same text)
    if (this.bar.value !== text) {
      this.bar.value = text;
      this.fitBar();
    }
  }

  /** F3 pastes a name, Shift+F3 opens Insert Function, Ctrl+F3 the Name Manager, Ctrl+Shift+F3 Create from Selection. */
  /** Shift+Alt+Right groups the selected rows or columns, Shift+Alt+Left ungroups them (Excel's keys). */
  private outlineKey(e: KeyboardEvent): boolean {
    if (!e.shiftKey || !e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return false;
    e.preventDefault();
    if (e.key === 'ArrowRight') this.outline.group();
    else this.outline.ungroup();
    return true;
  }

  /** Show or hide the formula bar (View > Formula Bar; dashboards have none). */
  showFormulaBar(): void {
    document.querySelector<HTMLElement>('#formula-bar')!.hidden = !!this.view.sheet?.dashboard || !formulaBarPrefs.shown;
    this.view.refresh();
  }

  /** The unit fits give their energies in changed (Settings ▸ Analysis): the charts and the panel show it. */
  unitsChanged(): void {
    if (!this.view.wb) return;
    this.view.render();
    this.schedulePanel();
  }

  private f3(e: KeyboardEvent): void {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.shiftKey) this.formulas.createFromSelection();
    else if (ctrl) this.formulas.nameManager();
    else if (e.shiftKey) this.formulas.insertFunction();
    else {
      const rc = this.view.screenRect(this.view.sel.active.r, this.view.sel.active.c);
      this.formulas.useInFormulaMenu(rc?.left ?? 200, (rc?.bottom ?? 200) + 2);
    }
  }

  /** The active cell's contents changed (an answer about its structure came, or an edit): show them, but never over typing. */
  private refreshBar(): void {
    const at = document.activeElement;
    if (!this.view.editing && at !== this.bar && at !== this.nameBox) this.showActive();
  }

  /** The name box and formula bar show the active cell. */
  private showActive(): void {
    const s = this.view.sheet;
    if (!s) { this.nameBox.value = ''; this.bar.value = ''; return; }
    const sel = this.view.sel;
    this.nameBox.value = this.formulas.nameFor(s, sel.range)
      ?? (sel.range.r1 === sel.range.r2 && sel.range.c1 === sel.range.c2 ? cellName(sel.active.r, sel.active.c) : selectionName(sel.range));
    const { r, c } = sel.active;
    const cell = s.cell(r, c);
    const spill = cell?.input ? null : s.spillAt(r, c);
    this.bar.classList.toggle('spilled', !!spill && !spill.blocked);
    if (spill && !spill.blocked) {
      // a cell an array spilled into shows the formula it came from, greyed: it is typed in its first cell
      this.bar.value = s.cell(spill.row, spill.col)?.input ?? '';
      this.bar.placeholder = '';
      this.bar.readOnly = false;
      this.bar.title = `Spilled from ${cellName(spill.row, spill.col)}: change the formula there.`;
    } else if (cell?.structure) {
      const v = s.values.get(keyOf(r, c));
      this.bar.value = typeof v === 'string' && v ? v : '';
      this.bar.placeholder = 'A drawn structure (its SMILES shows here)';
      this.bar.readOnly = true;
      this.bar.title = '';
    } else {
      this.bar.value = s.editInput(r, c) ?? '';
      this.bar.placeholder = '';
      this.bar.readOnly = false;
      this.bar.title = '';
    }
    this.fitBar();
  }

  // ---------------------------------------------------------------- the ribbon

  private wireRibbon(): void {
    const rb = this.ribbon;
    rb.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-sh]');
      if (!btn) return;
      this.ribbonCommand(btn.dataset.sh!, btn);
    });
    // the View and Page Layout tabs' on/off switches are checkboxes, as in Excel
    rb.addEventListener('change', (e) => {
      const box = (e.target as HTMLElement).closest<HTMLInputElement>('input[type=checkbox][data-sh]');
      if (box) this.ribbonCommand(box.dataset.sh!, box);
    });
    // units for reaction conditions, before "Other…"
    const numfmt = rb.querySelector<HTMLSelectElement>('#sh-numfmt')!;
    const units = document.createElement('optgroup');
    units.label = 'Units';
    for (const u of UNITS) units.append(new Option(`${u.name} (${u.unit})`, unitFormat(u)));
    numfmt.insertBefore(units, numfmt.querySelector('option[value=custom]'));
    numfmt.addEventListener('change', (e) => {
      const sel = e.target as HTMLSelectElement;
      const v = sel.value;
      if (v === 'custom') { this.focusFormat(); return; }
      this.style('Number Format', { numFmt: v === 'General' ? undefined : v });
      sel.blur();
      this.view.focus();
    });
    // the size box: any size can be typed, as in every mode's Font group (G5-26)
    const sizeBox = rb.querySelector<HTMLInputElement>('#sh-size')!;
    sizeBox.addEventListener('change', () => {
      const n = typedSize(sizeBox.value, 1, 409);
      if (typeof n === 'string') {
        // the real size goes back in the box, and the warning says what it takes (review of F5, R09)
        const { r, c } = this.view.sel.active;
        sizeBox.value = String(this.view.sheet?.styleAt(r, c)?.size ?? 11);
        this.host.flash(n, 5000);
        sizeBox.select();
        return;
      }
      this.style('Font Size', { size: n === 11 ? undefined : n });
      sizeBox.blur();
      this.view.focus();
    });
    sizeBox.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') sizeBox.dispatchEvent(new Event('change')); });
    const font = rb.querySelector<HTMLInputElement>('#sh-font')!;
    font.addEventListener('change', () => { this.look.setFont(font.value); });
    font.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this.look.setFont(font.value); this.view.focus(); }
      if (e.key === 'Escape') { e.preventDefault(); this.showRibbonState(); this.view.focus(); }
    });
    for (const box of rb.querySelectorAll<HTMLInputElement>('[data-spark-opt]')) {
      box.addEventListener('change', () => {
        this.sparks.setOption(box.dataset.sparkOpt as Parameters<SheetSparklines['setOption']>[0], box.checked);
        this.view.focus();
      });
    }
    // the ribbon's buttons keep the grid's focus, so keys go on working
    rb.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) e.preventDefault();
    });
    // ribbon tabs
    for (const b of rb.querySelectorAll<HTMLButtonElement>('[data-sh-tab]')) b.addEventListener('click', () => this.showRibbonTab(b.dataset.shTab!));
    // Table Design
    const table = () => this.tableHere();
    for (const box of rb.querySelectorAll<HTMLInputElement>('[data-table-opt]')) {
      box.addEventListener('change', () => {
        const t = table();
        if (!t) return;
        const opt = box.dataset.tableOpt as keyof TableDef;
        if (opt === 'totals') {
          this.formatting.toggleTotals(t);
          // (no room for the row, or the change refused: the box says what the table has)
          box.checked = !!table()?.totals;
        }
        else if (opt === 'header') {
          if (box.checked) this.formatting.addHeaderRow(t); else this.formatting.removeHeaderRow(t);
          box.checked = !!table()?.header;
        }
        else this.formatting.setTable(t, { [opt]: box.checked || undefined } as Partial<TableDef>, 'Table Options');
        this.view.focus();
      });
    }
    const name = rb.querySelector<HTMLInputElement>('#sh-table-name')!;
    name.addEventListener('change', () => {
      const t = table();
      const v = name.value.trim().replace(/\s+/g, '_');
      if (!t || !v) return;
      // (Excel's rules for a name: a letter or _ first, and nothing that reads as a cell, such as
      // Run1 or R1C1, which a PivotTable's source would read as cells)
      const problem = nameProblem(v);
      if (problem) { this.host.flash(problem.replace(/^A name/, 'A table name')); name.value = t.name; return; }
      // (a table's name is the workbook's: another table, on any sheet, or a defined name, may not have it)
      if (tableNames(this.book!).some((n) => n.toLowerCase() === v.toLowerCase() && !(n === t.name))) { this.host.flash(`The name ${v} is already used in this workbook. Choose a unique table name.`); name.value = t.name; return; }
      this.formatting.setTable(t, { name: v }, 'Rename Table');
    });
    for (const [id, key] of [['#sh-table-header', 'header'], ['#sh-table-band', 'band']] as const) {
      rb.querySelector<HTMLInputElement>(id)!.addEventListener('change', (e) => {
        const t = table();
        if (!t) return;
        this.formatting.setTable(t, { custom: { ...t.custom, [key]: (e.target as HTMLInputElement).value } }, 'Table Colors');
      });
    }
  }

  /** Show one of the ribbon's tabs. */
  private showRibbonTab(name: string): void {
    for (const x of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-sh-tab]')) x.setAttribute('aria-selected', String(x.dataset.shTab === name));
    for (const p of this.ribbon.querySelectorAll<HTMLElement>('[data-sh-panel]')) p.hidden = p.dataset.shPanel !== name;
  }

  /** The table the active cell is in. */
  private tableHere(): TableDef | undefined {
    const s = this.view.sheet;
    return s?.tableAt(this.view.sel.active.r, this.view.sel.active.c);
  }

  private ribbonCommand(name: string, btn: HTMLElement): void {
    const b = btn.getBoundingClientRect();
    switch (name) {
      case 'text-colour': this.colourMenu(b.left, b.bottom + 2, 'color'); return;
      case 'fill-colour': this.colourMenu(b.left, b.bottom + 2, 'fill'); return;
      case 'borders': this.bordersMenu(b.left, b.bottom + 2); return;
      case 'use-in-formula': this.formulas.useInFormulaMenu(b.left, b.bottom + 2); return;
      case 'fn-cat': {
        const cat = btn.dataset.cat as Category;
        if (CATEGORIES.includes(cat)) this.formulas.categoryMenu(cat, b.left, b.bottom + 2);
        return;
      }
      case 'insert': this.insertMenu(b.left, b.bottom + 2); return;
      case 'delete': this.deleteMenu(b.left, b.bottom + 2); return;
      case 'conditional-formatting': this.formatting.conditionalMenu(b.left, b.bottom + 2); return;
      case 'format-as-table': this.formatting.tableMenu(b.left, b.bottom + 2); return;
      case 'chart-type': this.charts.typeMenu(b.left, b.bottom + 2); return;
      case 'insert-shapes': this.objects.shapesMenu(b.left, b.bottom + 2); return;
      case 'page-margins': this.page.marginsMenu(b.left, b.bottom + 2); return;
      case 'page-orientation': this.page.orientationMenu(b.left, b.bottom + 2); return;
      case 'page-size': this.page.sizeMenu(b.left, b.bottom + 2); return;
      case 'print-area': this.page.printAreaMenu(b.left, b.bottom + 2); return;
      case 'page-breaks': this.page.breaksMenu(b.left, b.bottom + 2); return;
      case 'fit-wide': this.page.fitMenu(b.left, b.bottom + 2, 'wide'); return;
      case 'fit-tall': this.page.fitMenu(b.left, b.bottom + 2, 'tall'); return;
      case 'chart-fit': this.charts.fitMenu(b.left, b.bottom + 2); return;
      case 'chart-legend': this.charts.legendMenu(b.left, b.bottom + 2); return;
      case 'chart-palette': this.charts.paletteMenu(b.left, b.bottom + 2); return;
      case 'chart-errors': this.charts.errorsMenu(b.left, b.bottom + 2); return;
      case 'freeze-panes-menu': this.data.freezeMenu(b.left, b.bottom + 2); return;
      case 'find-select': this.findSelectMenu(b.left, b.bottom + 2); return;
      case 'fill-menu': this.fillMenu(b.left, b.bottom + 2); return;
      case 'paste-menu': this.pasteMenu(b.left, b.bottom + 2); return;
      case 'what-if': this.analysis.whatIfMenu(b.left, b.bottom + 2); return;
      case 'get-data': this.queries.getDataMenu(b.left, b.bottom + 2); return;
      case 'data-types': this.compounds.menu(b.left, b.bottom + 2); return;
      case 'insert-data': this.compounds.insertMenu(b.left, b.bottom + 2); return;
      case 'orientation': this.look.orientationMenu(b.left, b.bottom + 2); return;
      case 'cell-styles': this.look.cellStylesMenu(b.left, b.bottom + 2); return;
      case 'themes': this.look.themesMenu(b.left, b.bottom + 2); return;
      case 'theme-colours': this.look.coloursMenu(b.left, b.bottom + 2); return;
      case 'theme-fonts': this.look.fontsMenu(b.left, b.bottom + 2); return;
      case 'group-menu': this.outline.groupMenu(b.left, b.bottom + 2); return;
      case 'ungroup-menu': this.outline.ungroupMenu(b.left, b.bottom + 2); return;
      case 'spark-edit': this.sparks.editMenu(b.left, b.bottom + 2); return;
      case 'spark-style': this.sparks.styleMenu(b.left, b.bottom + 2); return;
      case 'spark-colour': this.sparks.colourMenu(b.left, b.bottom + 2); return;
      case 'spark-marker-colour': this.sparks.markerColourMenu(b.left, b.bottom + 2); return;
      case 'spark-axis': this.sparks.axisMenu(b.left, b.bottom + 2); return;
      case 'spark-empty': this.sparks.emptyMenu(b.left, b.bottom + 2); return;
      case 'spark-clear': this.sparks.clearMenu(b.left, b.bottom + 2); return;
      case 'pivot-layout': this.pivots.layoutMenu(b.left, b.bottom + 2); return;
      case 'pivot-subtotals': this.pivots.subtotalsMenu(b.left, b.bottom + 2); return;
      case 'pivot-grand': this.pivots.grandMenu(b.left, b.bottom + 2); return;
      case 'table-style': {
        const t = this.tableHere();
        if (t) this.formatting.tableMenu(b.left, b.bottom + 2, (style) => this.formatting.setTable(t, { style }, 'Table Style'));
        return;
      }
    }
    if (!this.run(name)) this.host.command?.(name);
  }

  private statusZoom: StatusZoom | null = null;

  /** The status bar's view buttons, zoom slider and percent (built on first use). */
  private showStatusBar(): void {
    if (!this.statusZoom) {
      const bar = document.querySelector<HTMLElement>('#sheet-statusbar');
      if (!bar) return;
      this.statusZoom = statusZoom({
        get: () => this.view.zoom * 100,
        set: (pct) => this.view.setZoom(pct / 100),
        fit: { label: '100%', icon: ACTUAL_ICON, run: () => this.view.setZoom(1) },
        refocus: () => this.view.focus(),
        min: 25, max: 400,
      });
      bar.append(this.statusZoom.el);
      for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-sh]')) {
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => { this.run(b.dataset.sh!); this.view.focus(); });
      }
      this.view.onZoom = () => this.statusZoom?.show();
    }
    this.statusZoom.show();
  }

  /**
   * Why a sheet command cannot run now (S15, S85; G5-28): the reason it would show in a toast,
   * null when it can, undefined when it has no check. The menus and the ribbon grey it out with
   * the reason in the tooltip.
   */
  cannotRun(name: string, lazy = false): string | null | undefined {
    const s = this.view.sheet;
    if (!s || !this.book) return CAN_RUN_CHECKS.has(name) ? null : undefined;
    return this.canRun.why(s, this.view.sel, name, this.book.edits, lazy);
  }

  /** Sheet commands (from the ribbon, the menus and keys). False when the name isn't one. */
  run(name: string): boolean {
    commandRun(name);
    const v = this.view;
    if (!this.book || !v.sheet) return false;
    const a = v.sheet.styleAt(v.sel.active.r, v.sel.active.c) ?? {};
    // File > Print > Paper Size
    const paper = name.startsWith('sheet-paper-') ? name.slice('sheet-paper-'.length) : '';
    if (paper && paper in SHEET_PAPERS) { this.page.set('Paper Size', { paper: paper as PaperName, paperOwn: undefined }); return true; }
    // while typing in a cell, Bold, Italic and Underline are for the selected text (issue #503)
    const typing = name === 'cell-bold' ? 'bold' : name === 'cell-italic' ? 'italic' : name === 'cell-underline' ? 'underline' : name === 'cell-strike' ? 'strike' : null;
    if (typing && v.styleTyping(typing)) { this.showRibbonState(); return true; }
    switch (name) {
      case 'cell-bold': this.style('Bold', { bold: !a.bold || undefined }); break;
      case 'cell-italic': this.style('Italic', { italic: !a.italic || undefined }); break;
      case 'cell-underline': this.style('Underline', { underline: !a.underline || undefined }); break;
      // the rest of the shared Font group (G5-26): strikethrough, subscript and superscript on the
      // whole text of the cells, and a size step up or down
      case 'cell-strike': this.style('Strikethrough', { strike: !a.strike || undefined }); break;
      case 'cell-sub': this.style('Subscript', { pos: a.pos === 'sub' ? undefined : 'sub' }); break;
      case 'cell-sup': this.style('Superscript', { pos: a.pos === 'sup' ? undefined : 'sup' }); break;
      case 'font-bigger': case 'font-smaller': {
        const n = stepSize(a.size ?? 11, name === 'font-bigger' ? 1 : -1);
        this.style('Font Size', { size: n === 11 ? undefined : n });
        break;
      }
      case 'align-left': case 'align-center': case 'align-right': {
        const al = name.slice(6) as 'left' | 'center' | 'right';
        this.style('Align', { align: a.align === al ? undefined : al });
        break;
      }
      case 'valign-top': case 'valign-middle': case 'valign-bottom': {
        const al = name.slice(7) as 'top' | 'middle' | 'bottom';
        this.style('Align', { valign: al === 'bottom' ? undefined : al });
        break;
      }
      case 'wrap': this.style('Wrap Text', { wrap: !a.wrap || undefined }); break;
      // on (as text is anyway, where it has formulas) or off for these cells
      case 'format-chem': this.style('Formula Style', { chem: this.chemShown() ? false : true }); break;
      case 'cell-raise-charges': this.raiseCharges(); break;
      case 'merge-cells': this.mergeCells(); break;
      // the objects kept from Excel (not shown here), for a sheet that shouldn't take them back (review F2-R11)
      case 'remove-embedded-objects': {
        const n = v.sheet.ole?.length ?? 0;
        if (n && !this.edit('Remove Embedded Objects', (s) => { s.removeOle(); })) break;
        this.host.flash(n ? `${n} embedded object${n > 1 ? 's' : ''} removed from this sheet.` : 'This sheet has no embedded objects.');
        break;
      }
      case 'format-general': this.style('Number Format', { numFmt: undefined }); break;
      case 'format-number': this.style('Number Format', { numFmt: FORMATS.number }); break;
      case 'format-percent': this.style('Number Format', { numFmt: FORMATS.percent }); break;
      case 'format-scientific': this.style('Number Format', { numFmt: FORMATS.scientific }); break;
      case 'decimals-more': case 'decimals-less': this.decimals(name === 'decimals-more' ? 1 : -1); break;
      case 'format-cells': this.focusFormat(); break;
      case 'fill-down': this.fillDown(); break;
      case 'fill-right': this.fillRight(); break;
      case 'autosum': this.autoSum(); break;
      case 'find': this.data.findReplace(false); break;
      case 'replace': this.data.findReplace(true); break;
      case 'find-next': this.data.findNext(); break;
      case 'go-to': this.data.goTo(); break;
      case 'go-to-special': this.data.goToSpecial(); break;
      case 'fill-series': this.data.series(); break;
      case 'flash-fill': this.data.flashFill(); break;
      case 'paste-special': this.data.pasteSpecial(); break;
      case 'paste-values': void this.paste(null, 'values'); break;
      case 'paste-transpose': void this.pasteWith({ what: 'all', transpose: true }); break;
      case 'text-to-columns': this.data.textToColumns(); break;
      case 'remove-duplicates': this.data.removeDuplicates(); break;
      case 'custom-sort': this.data.sortDialog(); break;
      case 'advanced-filter': this.data.advancedFilter(); break;
      case 'clear-filter': this.data.clearFilter(); break;
      case 'freeze-panes': this.data.freeze('cell'); break;
      case 'freeze-top-row': this.data.freeze('row'); break;
      case 'freeze-first-col': this.data.freeze('col'); break;
      case 'unfreeze-panes': this.data.freeze('off'); break;
      case 'split-window': this.data.toggleSplit(); break;
      case 'insert-cells': this.insertCells(); break;
      case 'delete-cells': this.deleteCells(); break;
      case 'hide-rows': this.hide('row', true); break;
      case 'unhide-rows': this.hide('row', false); break;
      case 'hide-cols': this.hide('col', true); break;
      case 'unhide-cols': this.hide('col', false); break;
      case 'insert-sheet': v.addSheet(); break;
      case 'sort-up': case 'sort-down': void this.sort(name === 'sort-down'); break;
      case 'filter': this.toggleFilter(); break;
      case 'filter-structure': this.filterByStructure(v.sel.active.c); break;
      case 'freeze-header': this.freezeHeader(); break;
      case 'property-column': void this.propertyColumns(); break;
      case 'isotope-pattern': void this.isotopePattern(); break;
      case 'reagent-table': this.reagentTable(); break;
      case 'structure-from-name': void this.structureFromName(); break;
      case 'draw-structure': this.drawStructure(v.sel.active.r, v.sel.active.c); break;
      case 'reset-calculated': this.resetCalculated(); break;
      case 'manage-rules': this.formatting.manage(); break;
      case 'new-rule': void this.formatting.ruleDialog(null); break;
      case 'insert-table': if (v.sheet.dashboard) void this.dashUi.addTile('table'); else void this.formatting.formatAsTable(this.tableHere()?.style ?? 'TableStyleMedium2'); break;
      case 'table-convert': { const t = this.tableHere(); if (t) this.formatting.convertToRange(t); break; }
      case 'table-colours-reset': { const t = this.tableHere(); if (t) this.formatting.setTable(t, { custom: undefined }, 'Table Colors'); break; }
      case 'chart-scatter': case 'chart-line': case 'chart-column': case 'chart-bar': case 'chart-area': case 'chart-pie':
      case 'chart-combo': case 'chart-histogram': case 'chart-box': case 'chart-bubble': case 'chart-radar':
      case 'chart-sankey': case 'chart-treemap': case 'chart-decomp':
        if (v.sheet.dashboard) {
          if (DASH_CHART_KINDS.includes(name.slice(6) as ChartKind)) void this.dashUi.addTile('chart', name.slice(6) as ChartKind);
          else this.host.flash('Dashboard tiles support scatter, line, column, bar, area, pie, Sankey, treemap and decomposition tree charts. Insert this chart type on a sheet instead.', 5000);
        } else this.charts.insert(name.slice(6) as ChartKind);
        break;
      case 'chart-gallery': this.chartGallery.toggle(buttonFor('chart-gallery', { kind: 'sh' }) ?? this.ribbon.querySelector<HTMLElement>('[data-sh="chart-gallery"]')); break;
      case 'dash-add-chart': void this.dashUi.addTile('chart'); break;
      case 'dash-add-kpi': void this.dashUi.addTile('kpi'); break;
      case 'dash-add-table': void this.dashUi.addTile('table'); break;
      case 'dash-add-slicer': void this.dashUi.addTile('slicer'); break;
      case 'dash-add-gallery': void this.dashUi.addTile('gallery'); break;
      case 'dash-add-text': void this.dashUi.addTile('text'); break;
      case 'dash-clear-filters': this.dashUi.clearFilters(); break;
      case 'dash-settings': v.dash.pick(null); this.renderPanel(); this.dashUi.focusPanel(); break;
      case 'insert-dashboard': v.addDashboard(); break;
      case 'chart-add-series': void this.charts.addSeries(); break;
      case 'chart-edit': this.charts.focusPanel(); break;
      case 'chart-titles': void this.charts.titles(); break;
      case 'chart-axes': void this.charts.axes(); break;
      case 'chart-labels': this.charts.toggleLabels(); break;
      case 'chart-copy': void this.charts.copyPicture(); break;
      case 'chart-save': void this.charts.savePicture(); break;
      case 'chart-delete': this.charts.deleteChart(); break;
      case 'copy': if (this.pageInk?.copy(null, false)) break; if (this.charts.chart) void this.charts.copyPicture(); else if (v.selectedObject) this.host.flash('Use Duplicate on the right-click menu to copy a picture or shape.'); else void this.copy(); break;
      // a chart or picture isn't cut (a paste can't bring it back): cells under it aren't either
      case 'cut': if (this.pageInk?.copy(null, true)) break; if (this.charts.chart || v.selectedObject) this.host.flash('Cut works on cells. Use Copy for a picture of this, or Delete to remove it.'); else void this.copy(true); break;
      case 'paste': void this.paste(null); break;
      case 'clear-contents': if (!this.pageInk?.erase()) v.clearSelection(); break;
      // (clearing cells cancels a pending Cut, as Delete does: a Paste would move the blanks)
      // (as in Excel, an edit ends a pending Cut)
      // (every area of the selection, in one step, as the formatting commands go over them)
      case 'clear-all': if (this.edit('Clear', (s) => { for (const a of v.areas()) s.clearShown(a, 'all'); })) this.endCut(); break;
      case 'clear-formats': if (this.edit('Clear Formats', (s) => { for (const a of v.areas()) s.clearShown(a, 'formats'); })) this.endCut(); break;
      case 'new-note': void this.notes.newNote(); break;
      case 'new-comment': void this.notes.newComment(); break;
      case 'edit-note': this.notes.edit(); break;
      case 'delete-note': case 'delete-comment': this.notes.remove(); break;
      case 'insert-link': void this.editLink(); break;
      case 'remove-link': this.removeLinks(); break;
      case 'open-link': { const l = v.linkOf(v.sel.active.r, v.sel.active.c); if (l) void followLink(l); else this.host.flash('The cell has no link.'); break; }
      case 'show-note': this.notes.toggleShown(); break;
      case 'show-all-notes': this.notes.toggleShowAll(); this.showRibbonState(); break;
      case 'convert-notes': this.notes.convertNotes(); break;
      case 'prev-comment': case 'next-comment': this.notes.step(name === 'next-comment'); break;
      case 'data-validation': this.validation.dialog(); break;
      case 'insert-function': this.formulas.insertFunction(); break;
      case 'name-manager': this.formulas.nameManager(); break;
      case 'define-name': void this.formulas.defineName(); break;
      case 'names-from-selection': this.formulas.createFromSelection(); break;
      case 'circle-invalid': this.validation.toggleCircles(); this.showRibbonState(); break;
      case 'pick-from-list': v.openDropDown(); break;
      case 'insert-picture-sheet': void this.objects.insertPicture(); break;
      case 'insert-text-box': this.objects.insertTextBox(); break;
      case 'format-object': void this.objects.format(); break;
      case 'print-titles': void this.page.printTitles(); break;
      case 'page-setup': void this.page.pageSetupWindow(); break;
      case 'header-footer': void this.page.headerFooter(); break;
      case 'page-scale': void this.page.scaleWindow(); break;
      case 'print-gridlines': this.page.toggle('gridlines'); break;
      case 'print-headings': this.page.toggle('headings'); break;
      case 'show-page-breaks': {
        v.showPageBreaks = !v.showPageBreaks;
        v.refresh();
        this.showRibbonState();
        // an empty sheet has no pages, so no breaks to show yet
        if (v.showPageBreaks && !printedCells(v.sheet) && !v.sheet.pageSetup?.printArea?.length) this.host.flash('Page breaks show as dashed lines once the sheet has something to print.', 4000);
        break;
      }
      case 'insert-page-break': this.page.insertBreak(); break;
      case 'set-print-area': this.page.setPrintArea(false); break;
      case 'add-print-area': this.page.setPrintArea(true); break;
      case 'remove-page-break': this.page.removeBreak(); break;
      case 'reset-page-breaks': this.page.set('Reset Page Breaks', { rowBreaks: undefined, colBreaks: undefined }); break;
      case 'sheet-margins-normal': case 'sheet-margins-wide': case 'sheet-margins-narrow': this.page.margins(name.slice('sheet-margins-'.length) as 'normal' | 'wide' | 'narrow'); break;
      case 'sheet-margins-custom': void this.page.pageSetupWindow('margins'); break;
      case 'sheet-portrait': this.page.set('Orientation', { orientation: undefined }); break;
      case 'sheet-landscape': this.page.set('Orientation', { orientation: 'landscape' }); break;
      case 'sheet-no-scaling': this.page.scaling('none'); break;
      case 'sheet-fit-page': this.page.scaling('page'); break;
      case 'sheet-fit-columns': this.page.scaling('columns'); break;
      case 'sheet-fit-rows': this.page.scaling('rows'); break;
      case 'clear-print-area': this.page.set('Clear Print Area', { printArea: undefined }); break;
      case 'print-preview': this.host.print?.(); break;
      case 'data-analysis': this.analysis.dataAnalysis(); break;
      case 'indent-more': case 'indent-less': this.look.indent(name === 'indent-more' ? 1 : -1); break;
      case 'subtotal': this.outline.subtotal(); break;
      case 'group': this.outline.group(); break;
      case 'ungroup': this.outline.ungroup(); break;
      case 'auto-outline': this.outline.autoOutline(); break;
      case 'clear-outline': this.outline.clear(); break;
      case 'show-detail': case 'hide-detail': this.outline.detail(name === 'show-detail'); break;
      case 'outline-settings': this.outline.settings(); break;
      case 'view-normal': this.views.layout('normal'); break;
      case 'view-page-layout': this.views.layout('pageLayout'); break;
      case 'view-break-preview': this.views.layout('pageBreakPreview'); break;
      case 'custom-views': this.views.customViews(); break;
      case 'view-gridlines': this.views.toggle('gridlines'); break;
      case 'view-headings': this.views.toggle('headings'); break;
      case 'view-formula-bar': this.views.toggleFormulaBar(); break;
      case 'spark-line': case 'spark-column': case 'spark-winloss': this.sparks.insert(name.slice(6) as SparkKind); break;
      case 'spark-type-line': case 'spark-type-column': case 'spark-type-winloss': this.sparks.setKind(name.slice(11) as SparkKind); break;
      case 'goal-seek': this.analysis.goalSeekWindow(); break;
      case 'data-table': this.analysis.dataTableWindow(); break;
      case 'solver': this.analysis.solverWindow(); break;
      case 'insert-pivot': this.pivots.insertWindow(); break;
      case 'insert-pivot-chart': this.pivots.pivotChart(); break;
      case 'pivot-fields': this.pivots.toggleFields(); break;
      case 'pivot-refresh': this.pivots.refresh(); break;
      case 'refresh-all': void this.refreshAll(); break;
      case 'from-text': void this.queries.fromText(); break;
      case 'from-json': void this.queries.fromJson(); break;
      case 'from-web': void this.queries.fromWeb(); break;
      case 'from-workbook': void this.queries.fromWorkbook(); break;
      case 'queries-pane': this.queries.queriesPane(); break;
      case 'compound': void this.compounds.convert(true); break;
      case 'compound-refresh': void this.compounds.refreshCards(); break;
      case 'compound-text': this.compounds.toText(); break;
      case 'pivot-source': this.pivots.changeSource(); break;
      case 'pivot-clear': this.pivots.clear(); break;
      case 'pivot-select': this.pivots.selectReport(); break;
      case 'pivot-details': this.pivots.showDetails(); break;
      case 'alt-text': void this.altText(); break;
      default: return false;
    }
    return true;
  }

  /** Refresh All: every query reads its source again, then every PivotTable (which may read a query's table). */
  async refreshAll(): Promise<void> {
    const wb = this.book;
    if (!wb) return;
    if (!wb.queries.length) { this.pivots.refreshAll(); return; }
    this.host.flash(`Refreshing ${wb.queries.length} quer${wb.queries.length > 1 ? 'ies' : 'y'}…`, 60000);
    // the sources are read first; then the queries' tables and the PivotTables are written as one step
    const read = await this.queries.readQueries();
    // (the sources take time to read: with another workbook showing now, nothing is written, and the cursor of this edit is not its)
    if (this.book !== wb) { this.host.flash(`Refresh All was not done: ${whyAway({ view: { wb: this.book, sheet: null }, isOpen: (book) => this.host.isOpen(book) }, wb)}.`, 6000); return; }
    const problems = [...read.problems];
    let piv: ReturnType<SheetPivots['refreshAll']> = { count: 0, problems: [] };
    this.view.commitEdit();
    wb.edit('Refresh All', () => {
      problems.push(...read.write());
      // the PivotTables read the tables the queries just wrote, so their values are worked out first
      wb.settle();
      piv = this.pivots.refreshAll(true);
    }, this.view.place());
    this.view.refresh();
    this.queries.refreshPane();
    problems.push(...piv.problems);
    const done = [`${wb.queries.length} quer${wb.queries.length > 1 ? 'ies' : 'y'}`, ...(piv.count ? [`${piv.count} PivotTable${piv.count > 1 ? 's' : ''}`] : [])].join(' and ');
    this.host.flash(problems.length ? problems.join(' ') : `Refreshed ${done}.`, problems.length ? 9000 : 3000);
  }

  /** Alt Text… for the chart or picture picked. */
  async altText(): Promise<boolean> {
    if (this.view.selectedChart) return this.charts.altText();
    if (this.objects.picked) return this.objects.altText();
    this.host.flash('Click a chart or picture first, then Alt Text.');
    return false;
  }

  /** Go to what an accessibility issue is about: a cell, chart, picture or sheet. */
  goToIssue(p: IssuePlace): void {
    const v = this.view;
    if (!this.book || !('sheet' in p)) return;
    v.goSheet(p.sheet);
    const s = this.book.sheets[p.sheet];
    if (p.kind === 'cell') v.selectCell(p.row, p.col);
    else if (p.kind === 'sheet-chart') {
      const c = s.charts.find((x) => x.id === p.id);
      if (c) { v.selectCell(c.at.row, c.at.col); v.pickChart(c.id); }
    } else if (p.kind === 'sheet-object') {
      const o = s.objects.find((x) => x.id === p.id);
      if (o) { v.selectCell(o.at.row, o.at.col); v.pickObject(o.id); }
    }
  }

  /** Change the look of the selected cells. */
  /**
   * Raise Charge Digits on the selected cells' text (text/charge-digits.ts): each ion's charge
   * digits and sign go up as a run of their own (Fe₃⁺ → Fe³⁺, SO₄₂⁻ → SO₄²⁻); one undo step. A
   * number, date or formula is left alone, and an ion that could be read two ways is named in the
   * status bar.
   */
  private raiseCharges(): void {
    const v = this.view, s = v.sheet;
    if (!s || !this.finishTyping()) return;
    const changes: { r: number; c: number; runs: TextRun[] | undefined }[] = [];
    const notes: string[] = [];
    // (only the cells in use, each once and in reading order over every selected area: a whole column or a big
    // selection is looked at whole, none skipped)
    const keys = new Set(v.areas().flatMap((a) => { const R = s.clip(a); return R ? s.keysIn(R) : []; }));
    for (const k of [...keys].sort((x, y) => x - y)) {
      const r = rowOf(k), c = colOf(k);
      const cell = s.cell(r, c);
      if (!cell?.input || !canHoldRuns(cell.input)) continue;
      const text = typedText(cell.input);
      const looks = looksOf(text, runsOf(cell));
      const edits = chargeDigitEdits(text, (i) => looks[i]?.pos === 'sup', 0, text.length, (i) => looks[i]?.pos === 'sub');
      if (chargeNote.text) notes.push(chargeNote.text);
      if (!edits.length) continue;
      for (const e of edits) for (let i = e.start; i < e.end; i++) looks[i] = { ...looks[i], pos: 'sup' };
      changes.push({ r, c, runs: runsFrom(text, looks) });
    }
    // (only the runs change: the cell keeps everything else it holds, a compound's card, a drawing, an
    // array formula's block, which typing the text in again would drop; outside review of #1302)
    if (changes.length && !this.edit('Raise Charge Digits', (sh) => {
      for (const ch of changes) {
        const old = sh.cell(ch.r, ch.c);
        if (old) sh.setCell(ch.r, ch.c, { ...old, runs: runsOf({ input: old.input, runs: ch.runs }) });
      }
    })) return;
    if (notes.length) this.host.flash(notes[0], 6000);
    else if (!changes.length) this.host.flash('No charges to raise: select cells with ions such as Fe³⁺ or SO₄²⁻.');
  }

  /** The cells in use in every block selected (Ctrl+click), each once, in reading order. */
  private keysSelected(s: Sheet, part: (a: Range) => Range | null = (a) => a): number[] {
    const keys = new Set<number>();
    for (const a of this.view.areas()) { const R = part(a); if (R) for (const k of s.keysIn(R)) keys.add(k); }
    return [...keys].sort((a, b) => a - b);
  }

  private style(label: string, patch: Partial<CellStyle>): void {
    const v = this.view;
    this.edit(label, (s) => { for (const a of v.areas()) s.patchStyle(growToMerges(s, a), patch); });
  }

  // ---------------------------------------------------------------- links

  /** Insert > Link (Ctrl+K): link the selected cells to a web page, DOI, file, e-mail address or cell. */
  private async editLink(): Promise<void> {
    const v = this.view, wb = this.book, s = v.sheet;
    if (!wb || !s || !this.finishTyping()) return;
    const { r, c } = v.sel.active;
    const cell = s.cell(r, c);
    const formula = !!cell?.input?.startsWith('=');
    const shown = formula ? null : s.shownText(r, c);
    const places: LinkPlace[] = wb.sheets.filter((x) => !x.dashboard).map((x) => ({ link: `#${x.name}`, label: x.name }));
    const old = cell?.link ? cellOfLink(cell.link) : null;
    const got = await askLink({
      text: shown, link: cell?.link && old ? `#${old.sheet ?? s.name}` : cell?.link, places, placeTitle: 'Cell in this workbook',
      placeTyped: { label: 'Cell', value: old?.cell ?? 'A1', make: (sheet, ref) => { const at = ref.trim().replace(/\$/g, '').toUpperCase(); return parseCellRef(at) ? cellLink(sheet.slice(1), at) : null; } },
    });
    v.focus();
    if (!got || this.view.sheet !== s) return;
    if ('remove' in got) { this.removeLinks(); return; }
    // a whole row or column is linked as far as the cells in use go; any other block, all of it
    // (every block selected, the active one first; together no more than MAX_CELLS cells)
    const linked: Range[] = [];
    let room = MAX_CELLS, cut = false;
    for (const a of v.areas()) {
      const range = growToMerges(s, usedPart(a, s.lastRow, s.lastCol));
      const width = range.c2 - range.c1 + 1;
      const rows = Math.min(range.r2 - range.r1 + 1, Math.max(linked.length ? 0 : 1, Math.floor(room / width)));
      cut ||= rows < range.r2 - range.r1 + 1;
      if (rows) linked.push({ ...range, r2: range.r1 + rows - 1 });
      room -= rows * width;
    }
    // (a cell of a spilled array shows the array's value: text of its own there would break the array)
    const spilled = s.spillOwner.has(keyOf(r, c)) && got.text !== undefined && got.text !== shown;
    if (!this.edit(cell?.link ? 'Edit Link' : 'Insert Link', (sh) => {
      for (const range of linked) for (let row = range.r1; row <= range.r2; row++) {
        for (let col = range.c1; col <= range.c2; col++) {
          sh.setLink(row, col, got.link);
          // the text shown: what was typed in the window (the active cell), or the address in an empty cell
          // (a property column's calculated value and a spilled one stay: the cell is not empty, its content is not its own)
          if (sh.spillOwner.has(keyOf(row, col))) continue;
          if (row === r && col === c && got.text !== undefined && got.text !== shown) sh.setInput(row, col, got.text || describeLink(got.link));
          else if (!sh.cell(row, col)?.input && !sh.cell(row, col)?.structure && !calculatedAt(sh, keyOf(row, col))) sh.setInput(row, col, describeLink(got.link));
        }
      }
      // Excel's Hyperlink look: blue and underlined
      for (const range of linked) sh.patchStyle(range, { color: LINK_COLOUR, underline: true });
    })) return;
    if (cut) this.host.flash(`That is more cells than one link can go on at once: the first ${linked.reduce((n, a) => n + a.r2 - a.r1 + 1, 0)} rows are linked.`, 6000);
    else if (spilled) this.host.flash('The cell is linked, but its text was not changed: it is part of a spilled array.', 6000);
  }

  /** Remove Link (Excel's Clear Hyperlinks): the selected cells keep their text, without the blue and the underline. */
  private removeLinks(): void {
    const v = this.view, s = v.sheet;
    if (!s) return;
    const keys = this.keysSelected(s, (a) => growToMerges(s, a)).filter((k) => s.cells.get(k)?.link);
    if (!keys.length) { this.host.flash('No links in the selected cells.'); return; }
    this.edit('Remove Link', (sh) => {
      for (const k of keys) {
        const c = sh.cells.get(k)!;
        const st = c.style && c.style.color?.toLowerCase() === LINK_COLOUR ? { ...c.style, color: undefined, underline: undefined } : c.style;
        sh.setCell(rowOf(k), colOf(k), { ...c, link: undefined, style: st });
      }
    });
  }

  /** Go to a cell a link points to (#Sheet1!B4); false when there is no such sheet or cell. */
  goToPlace(link: string): boolean {
    const wb = this.book, v = this.view;
    const at = cellOfLink(link);
    if (!wb || !at) return false;
    const i = at.sheet === null ? wb.active : wb.sheets.findIndex((x) => x.name.toLowerCase() === at.sheet!.toLowerCase());
    const ref = parseCellRef(at.cell);
    if (i < 0 || !ref) return false;
    v.goSheet(i);
    v.selectCell(ref.row, ref.col);
    v.focus();
    return true;
  }

  /** One undoable change to the sheet showing, remembering the selection for undo. False when it was not made. */
  private edit(label: string, fn: (s: Sheet) => void, after?: () => Range, keepTyping = false): boolean {
    const wb = this.book;
    const s = this.view.sheet;
    if (!wb || !s) return false;
    // (typing its cell's rule refused stays, with its alert: the command waits rather than changing the cells under it)
    if (!keepTyping && !this.finishTyping()) return false;
    wb.edit(label, () => fn(s), this.view.place(), after ? () => ({ sheet: s, sel: after() }) : undefined);
    this.view.refresh();
    this.schedulePanel();
    return true;
  }

  /**
   * Put in what is being typed in the sheet, before a command reads the cells and then waits (a window, the
   * chemistry): false when the typing stays, its cell's rule having refused it until its alert is answered.
   */
  private finishTyping(): boolean {
    this.view.commitEdit();
    return !this.view.editing;
  }

  /**
   * One undoable change to a given sheet, for work that awaited (names read, look-ups): the sheet
   * may no longer be the one showing, and is then changed where it is. False when its workbook
   * was closed or the sheet deleted meanwhile, or typing in a cell was refused. Typing in a cell goes on (keepTyping) for results
   * that arrive by themselves.
   */
  private editSheet(s: Sheet, label: string, fn: (s: Sheet) => void, sel?: Range, keepTyping = false, after?: () => Range): boolean {
    const wb = s.wb;
    if (!this.host.isOpen(wb) || !wb.sheets.includes(s)) return false;
    if (wb === this.book && s === this.view.sheet) return this.edit(label, fn, after, keepTyping);
    wb.edit(label, () => fn(s), sel ? { sheet: s, sel } : undefined, after ? () => ({ sheet: s, sel: after() }) : undefined);
    if (wb === this.book) { this.view.refresh(); this.schedulePanel(); } else this.host.changed(wb);
    return true;
  }

  /** A window's answer: one undoable change where it was opened (`on`), said when that is gone; with no `on`, to the sheet showing. */
  private editOn(label: string, fn: (s: Sheet) => void, on?: SheetPlace): boolean {
    if (!on) return this.edit(label, fn);
    const wb = on.sheet.wb, gone = !this.host.isOpen(wb) ? 'its workbook was closed' : !wb.sheets.includes(on.sheet) ? 'its sheet was deleted' : '';
    if (gone) this.host.flash(`${label} was not done: ${gone}.`, 6000);
    return !gone && this.editSheet(on.sheet, label, fn, on.sel);
  }

  /** Format Painter: the formats of the cells selected (null with no sheet). */
  pickFormats(): CellBlock | null {
    const s = this.view.sheet;
    if (!s) return null;
    this.view.commitEdit();
    const R = this.view.sel.range, C = copyRange(s, R);
    return keepExtras(s.copy(R), s, C.r1 <= C.r2 && C.c1 <= C.c2 ? C : R, R);
  }

  /** Format Painter: give the cells just clicked or dragged over the formats picked up. */
  paintFormats(block: CellBlock): void {
    let target = this.view.sel.range, whole = true, covers = false;
    if (!this.edit('Format Painter', (sh) => {
      target = paintCells(sh, block, target);
      // (conditional formatting is painted too, and merged cells, as in Excel, when the block fits a whole number of times)
      // (whole columns or rows were read only as far as they are used: they go on once, all of them)
      const F = block.extras?.full, all = { rows: target.r2 >= MAX_ROWS - 1 && F && F.r2 >= MAX_ROWS - 1, cols: target.c2 >= MAX_COLS - 1 && F && F.c2 >= MAX_COLS - 1 };
      const down = all.rows ? 1 : (target.r2 - target.r1 + 1) / block.rows, across = all.cols ? 1 : (target.c2 - target.c1 + 1) / block.cols;
      // (whole columns painted from a row down take the same rows of those picked up, as their cells' formats do)
      const same = block.colStyles && all.rows && target.r1 > 0;
      if (block.extras && Number.isInteger(down) && Number.isInteger(across)) whole = pasteExtras(sh, block.extras, block, { row: same ? 0 : target.r1, col: target.c1, down, across, ...(same ? { from: target.r1 } : {}), covers: () => { covers = true; } }, { merges: true, conditional: true });
    }, () => target)) return;
    if (!whole || covers) this.host.flash([whole ? '' : TOO_MANY_PIECES, covers ? VALUES_UNDER : ''].filter(Boolean).join(' '), 7000);
    this.view.select(target, { r: target.r1, c: target.c1 });
  }

  /** Format Favorites: the look of the selected shape or text box, else of the active cell. */
  favoriteLook(): FavoriteLook | null {
    const s = this.view.sheet;
    if (!s) return null;
    this.view.commitEdit();
    const o = this.view.selectedObject;
    if (o) {
      if (o.kind === 'picture') return null;
      const k = objectLook(o);
      const run: RunLook = { ...(o.bold ? { bold: true } : {}), ...(o.italic ? { italic: true } : {}), ...(o.font ? { font: o.font } : {}), ...(o.size ? { size: o.size } : {}), color: k.color };
      return {
        shape: { filled: k.fill !== 'none', ...(k.fill !== 'none' ? { fillColor: k.fill } : {}), lineWidth: k.line === 'none' ? 0 : k.lineW, ...(k.line !== 'none' ? { color: k.line } : {}) },
        text: { run, ...(o.align ? { justify: o.align } : {}) },
        colour: { color: k.color },
      };
    }
    return cellFavoriteLook(s.styleAt(this.view.sel.active.r, this.view.sel.active.c) ?? {});
  }

  /** Format Favorites: give the selected shape or text box, or the selected cells, a favorite's look (one undo step). */
  paintFavorite(look: FavoriteLook, name: string): boolean {
    const s = this.view.sheet;
    if (!s) return false;
    this.view.commitEdit();
    const o = this.view.selectedObject;
    if (o) {
      if (o.kind === 'picture') return false;
      const next: SheetObject = { ...o };
      const sh = look.shape, run = look.text?.run;
      const fill = favoriteFill(sh);
      if (sh?.filled !== undefined) next.fill = fill ?? 'none';
      if (sh?.lineWidth !== undefined) { if (sh.lineWidth <= 0) next.line = 'none'; else { next.lineW = sh.lineWidth; if (sh.color) next.line = sh.color; } }
      else if (sh?.color) next.line = sh.color;
      // (a look's own color, with no text color, is its outline's: not the text's when the fill is that color too)
      const color = run?.color ?? look.colour?.color;
      if (color && (run?.color || !fill || color.toLowerCase() !== fill.toLowerCase())) next.color = color;
      if (run?.bold !== undefined) next.bold = run.bold || undefined;
      if (run?.italic !== undefined) next.italic = run.italic || undefined;
      if (run?.font) next.font = run.font;
      if (run?.size) next.size = run.size;
      const j = look.text?.justify;
      if (j === 'left' || j === 'center' || j === 'right') next.align = j;
      this.view.replaceObject(next, `Format Favorite “${name}”`);
      return true;
    }
    const got = favoriteCellLook(look);
    if (!got) return false;
    // (one held back by an entry that isn't allowed has its alert: the favorite itself can be taken)
    this.edit(`Format Favorite “${name}”`, (sh) => {
      for (const a of this.view.areas()) {
        const R = growToMerges(sh, a);
        sh.patchStyle(R, got.patch);
        if (got.borders) sh.patchStyle(R, { borders: got.borders });
      }
    });
    return true;
  }

  private decimals(delta: 1 | -1): void {
    const v = this.view;
    const s = v.sheet!;
    const { r, c } = v.sel.active;
    const code = changeDecimals(s.styleAt(r, c)?.numFmt, delta, s.shownText(r, c));
    this.style(delta > 0 ? 'More Decimal Places' : 'Fewer Decimal Places', { numFmt: code === 'General' ? undefined : code });
  }

  private mergeCells(): void {
    const v = this.view;
    const s = v.sheet!;
    const R = v.sel.range;
    const m = s.mergeAt(v.sel.active.r, v.sel.active.c);
    if (m && R.r1 >= m.r1 && R.r2 <= m.r2 && R.c1 >= m.c1 && R.c2 <= m.c2) {
      this.edit('Unmerge', (sh) => { sh.unmerge(m); for (const a of v.sel.more ?? []) sh.unmerge(a); });
      return;
    }
    // (every block selected with Ctrl is merged by itself, as in Excel)
    const blocks = v.areas().filter((a) => a.r1 !== a.r2 || a.c1 !== a.c2);
    if (!blocks.length) { this.host.flash('Select two or more cells to merge.'); return; }
    if (blocks.some((a, i) => blocks.some((b, j) => j < i && rangesOverlap(a, b)))) { this.host.flash('Selected blocks that overlap can\'t be merged. Select them again so that no cell is in two of them.'); return; }
    // (as in Excel, where Merge & Center is off in a table: a file with merged cells in one opens there as damaged)
    if (s.tables.some((t) => blocks.some((a) => rangesOverlap(t.range, a)))) { this.host.flash('Cells in a table can\'t be merged. Use Table Design ▸ Convert to Range first.'); return; }
    if (blocks.some((a) => a.r2 - a.r1 > 5000 || a.c2 - a.c1 > 500)) { this.host.flash('That is too large a block to merge.'); return; }
    const losses = blocks.map((A) => {
      // (a lone apostrophe is an empty cell typed as text, as Sheet.merge has it; a link with no text is no value, but only one link stays)
      const at = s.keysIn(A).sort((a, b) => a - b), corner = keyOf(A.r1, A.c1);
      const values = at.filter((k) => { const c = s.cells.get(k); return (c?.input && c.input !== "'") || c?.structure || c?.rich; });
      // (the link that stays: the corner's when the value is there, the value's own, else the corner's, and with no value the first)
      const linked = at.filter((k) => s.cells.get(k)?.link), has = (k: number) => linked.includes(k);
      const kept = values.length ? (values[0] !== corner && has(values[0]) ? values[0] : has(corner) ? corner : null) : linked[0] ?? null;
      const lost = linked.length - (kept === null ? 0 : 1);
      return { values, corner, kept, lost };
    });
    if (!this.edit('Merge and Center', (sh) => {
      // (Sheet.merge keeps the first value when the top-left cell is empty, and clears the rest)
      for (const A of blocks) { sh.merge(A); sh.patchStyle({ r1: A.r1, c1: A.c1, r2: A.r1, c2: A.c1 }, { align: 'center' }); }
    })) return;
    const { values, corner, kept, lost } = losses.find((x) => x.values.length > 1) ?? losses.find((x) => x.lost) ?? losses[0];
    if (values.length > 1) this.host.flash('Merging keeps only the first value, reading from the upper left (Undo brings the others back).', 6000);
    else if (lost) this.host.flash(kept === null ? `Merging removes the link${lost > 1 ? 's' : ''} of the other cells (Undo brings ${lost > 1 ? 'them' : 'it'} back).`
      : kept === values[0] && kept !== corner ? `Merging keeps only one link, that of the value kept (Undo brings the other${lost > 1 ? 's' : ''} back).` : `Merging keeps only the upper left link (Undo brings the other${lost > 1 ? 's' : ''} back).`, 6000);
  }

  private colourMenu(x: number, y: number, which: 'color' | 'fill'): void {
    dismissPopupMenu();
    const m = document.createElement('div');
    m.className = 'menu popup-menu colour-menu';
    m.setAttribute('role', 'menu');
    const grid = document.createElement('div');
    grid.className = 'colour-grid';
    const pick = (c: string | undefined) => {
      m.remove();
      this.style(which === 'fill' ? 'Fill Color' : 'Text Color', which === 'fill' ? { fill: c } : { color: c });
      this.view.focus();
    };
    for (const c of COLOURS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'swatch';
      b.style.background = c;
      b.title = c;
      b.setAttribute('aria-label', c);
      b.addEventListener('click', () => pick(c));
      grid.append(b);
    }
    const none = document.createElement('button');
    none.type = 'button';
    none.textContent = which === 'fill' ? 'No Fill' : 'Automatic';
    none.addEventListener('click', () => pick(undefined));
    const more = document.createElement('label');
    more.className = 'colour-more';
    const input = document.createElement('input');
    input.type = 'color';
    input.dataset.systemPicker = '';
    input.addEventListener('change', () => pick(input.value));
    more.append('More Colors… ', input);
    m.append(themeColourGrid(this.look.theme, pick), grid, paletteRows(undefined, pick, () => m.remove()), none, more);
    document.body.append(m);
    m.style.left = `${Math.min(x, innerWidth - m.offsetWidth - 4)}px`;
    m.style.top = `${y}px`;
    closeOutside(m);
  }

  private bordersMenu(x: number, y: number): void {
    const v = this.view;
    const set = (how: Parameters<Sheet['setBorders']>[1], label: string) => () => this.edit(label, (s) => { for (const a of v.areas()) s.setBorders(growToMerges(s, a), how); });
    popupMenu(x, y, [
      ['Bottom Border', set('bottom', 'Bottom Border')],
      ['Top Border', set('top', 'Top Border')],
      ['Top and Bottom Border', set('top-bottom', 'Top and Bottom Border')],
      ['Thick Bottom Border', set('thick-bottom', 'Thick Bottom Border')],
      ['Outside Borders', set('outside', 'Outside Borders')],
      ['All Borders', set('all', 'All Borders')],
      null,
      ['No Border', set('none', 'No Border')],
    ]);
  }

  /** Home > Find & Select ▾, as Excel's. */
  private findSelectMenu(x: number, y: number): void {
    const special = (kind: SpecialKind) => () => {
      const v = this.view;
      const got = goToSpecial(v.sheet!, pickedCells(v.sheet!, v.sel.range), v.sel.active, { kind });
      if (got) v.selectAreas(got);
      else this.host.flash('No cells were found.');
    };
    popupMenu(x, y, [
      ['Find… (Ctrl+F)', () => this.run('find')],
      ['Replace… (Ctrl+H)', () => this.run('replace')],
      ['Go To… (Ctrl+G)', () => this.run('go-to')],
      ['Go To Special…', () => this.run('go-to-special')],
      null,
      ['Formulas', special('formulas')],
      ['Notes and Comments', special('notes')],
      ['Constants', special('constants')],
      ['Blanks', special('blanks')],
      ['Conditional Formatting', special('condformats')],
      ['Data Validation', special('validation')],
    ]);
  }

  /** Home > Fill ▾ */
  private fillMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Down (Ctrl+D)', () => this.run('fill-down')],
      ['Right (Ctrl+R)', () => this.run('fill-right')],
      ['Series…', () => this.run('fill-series')],
      ['Flash Fill (Ctrl+E)', () => this.run('flash-fill')],
    ]);
  }

  /** Home > Paste ▾ */
  private pasteMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Paste', () => void this.paste(null)],
      ['Paste Values', () => void this.paste(null, 'values')],
      ['Paste Formulas', () => void this.pasteWith({ what: 'formulas' })],
      ['Paste Formatting', () => void this.paste(null, 'formats')],
      ['Transpose', () => void this.pasteWith({ what: 'all', transpose: true })],
      ['Paste SMILES', () => { this.host.command?.('paste-smiles'); }],
      null,
      ['Paste Special… (Ctrl+Alt+V)', () => this.run('paste-special')],
    ]);
  }

  private insertMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Insert Sheet Rows', () => this.insertCells('row')],
      ['Insert Sheet Columns', () => this.insertCells('col')],
      ['Insert Sheet', () => this.view.addSheet()],
    ]);
  }

  private deleteMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Delete Sheet Rows', () => this.deleteCells('row')],
      ['Delete Sheet Columns', () => this.deleteCells('col')],
      ['Delete Sheet', () => this.view.deleteSheet()],
    ]);
  }

  /**
   * Ends a pending Cut once its cells are others than those cut (a sort, rows deleted above, a value typed, the Undo of
   * any of them): pasting would move those. A change elsewhere, such as a new sheet or a wider column, leaves it pending.
   */
  private endStaleCut(): void {
    const c = this.clip, edits = c?.sheet.wb.edits;
    if (!c?.cut || edits === c.edits) return;
    c.edits = edits!;
    // (a sort of these rows, or its Undo or Redo, moves them even where equal values change places; a sort elsewhere after
    // one of these rows doesn't)
    const now = c.sheet.lastSort, was = c.sort;
    const moved = now?.id === was?.id ? [] : now && now.before === (was?.id ?? 0) ? [now] : was && was.before === (now?.id ?? 0) ? [was] : [now, was];
    const sorted = moved.some((x) => {
      if (!x || !rangesOverlap(x, c.range)) return false;
      const [from, to] = x.across ? [c.range.c1, c.range.c2] : [c.range.r1, c.range.r2];
      if (to - from > x.lines.size) return [...x.lines].some((i) => i >= from && i <= to);
      for (let i = from; i <= to; i++) if (x.lines.has(i)) return true; // bounded: the lines that moved
      return false;
    });
    c.sort = now;
    if (!sorted && c.sheet.wb.sheets.includes(c.sheet) && sameCells(c.cells, cellsIn(c.sheet, c.range))) return;
    this.endCut();
    // (kept as a copy, so a browser whose clipboard holds only text still pastes the formulas rather than what they showed)
    this.clip = { ...c, cut: false };
    this.endedCut = c;
  }
  /** The last Cut ended by a change to its cells: pasting it only copies, which is then said. */
  private endedCut: { own: string; id: string } | null = null;

  /** Escape: no cells are marked as copied, and a pending Cut is off. */
  escapeCopy(): void {
    // (nor does one that still waits for results go on the clipboard)
    this.copyEscapes++;
    if (this.copying) { this.copyAsked++; this.copying = null; this.copyOver(false); this.host.flash('The cells were not copied.'); }
    if (this.view.copied) { this.view.copied = null; this.view.render(); }
    this.endCut();
  }

  /** Ends a pending Cut (its marching ants go). */
  private endCut(): void {
    if (!this.clip?.cut) return;
    this.clip = null; this.view.copied = null; this.view.render();
  }

  /** A column delete waits for substructure matches: a second one meanwhile is not made. */
  private deleteWaiting = false;

  private wholeRows(R: Range): boolean { return R.c1 === 0 && R.c2 >= MAX_COLS - 1; }
  private wholeCols(R: Range): boolean { return R.r1 === 0 && R.r2 >= MAX_ROWS - 1; }

  /** What Insert and Delete take: rows or columns, when every block selected is whole ones. */
  private linesPicked(): 'row' | 'col' | undefined {
    const areas = this.view.areas();
    return areas.every((a) => this.wholeRows(a)) ? 'row' : areas.every((a) => this.wholeCols(a)) ? 'col' : undefined;
  }

  private insertCells(kind?: 'row' | 'col'): void {
    const v = this.view;
    kind ??= this.linesPicked();
    if (!kind) { const b = under('insert', this.ribbon.getBoundingClientRect(), { kind: 'sh', gap: 2 }); this.insertMenu(b.left, b.bottom); return; }
    // (above or left of each block selected, as many as it has)
    const lines = selectedLines(lineAreas(v.areas(), kind), kind, (a) => (kind === 'row' ? a.r2 - a.r1 : a.c2 - a.c1) + 1);
    // as Excel does, nothing is inserted (and nothing is undone) when it would push something off the sheet
    if (v.sheet?.insertsLoseData(kind, [...lines].reverse())) {
      this.host.flash(SHIFT_OFF_SHEET, 8000);
      return;
    }
    this.edit(kind === 'row' ? 'Insert Sheet Rows' : 'Insert Sheet Columns', (s) => { for (const { at, n } of lines) if (kind === 'row') s.insertRows(at, n); else s.insertCols(at, n); });
  }

  private deleteCells(kind?: 'row' | 'col'): void {
    const v = this.view;
    const R = v.sel.range;
    kind ??= this.linesPicked();
    if (!kind) { const b = under('delete', this.ribbon.getBoundingClientRect(), { kind: 'sh', gap: 2 }); this.deleteMenu(b.left, b.bottom); return; }
    const s = v.sheet!;
    const lines = selectedLines(lineAreas(v.areas(), kind), kind, (a) => deleteCount(a, kind, kind === 'row' ? s.lastRow : s.lastCol)), blocks = JSON.stringify(v.areas());
    const run = () => this.edit(kind === 'row' ? 'Delete Sheet Rows' : 'Delete Sheet Columns', (sh) => { if (kind === 'row') sh.deleteRowRuns(lines); else for (const { at, n } of lines) sh.deleteCols(at, n); });
    // a filtered column going shows the rows the other conditions let through: when a condition's
    // column is among those deleted, the matches of the substructure conditions left are found
    // first, so a row that fails one is not shown as unknown
    const inR = (c: number) => lines.some(({ at, n }) => c >= at && c < at + n);
    const conds = kind === 'col' && s.filter ? Object.entries(s.filter.conditions) : [];
    const subs = conds.some(([c]) => inR(Number(c))) ? conds.filter(([c, cond]) => cond.kind === 'substructure' && !inR(Number(c))) : [];
    if (!subs.length) { run(); return; }
    if (this.deleteWaiting) return;
    const rows = s.filterRows();
    this.book?.recalc();
    if (rows) for (const [c, cond] of subs) for (let r = rows.r1; r <= rows.r2; r++) s.passes(r, Number(c), cond);
    if (!this.chem.busy) { run(); return; }
    const wb = this.book!;
    const mark = wb.historyMark;
    this.deleteWaiting = true;
    this.host.flash('Finding which rows match…', 60000);
    void (async () => {
      try { await this.chem.settled(); } finally { this.deleteWaiting = false; }
      this.host.flash('', 0);
      // anything changed meanwhile (an edit, Undo, another sheet or selection): the delete is not made
      const sel = this.view.sel.range;
      if (this.book !== wb || this.view.sheet !== s || !sameMark(mark, wb.historyMark)
        || sel.r1 !== R.r1 || sel.c1 !== R.c1 || sel.r2 !== R.r2 || sel.c2 !== R.c2 || JSON.stringify(this.view.areas()) !== blocks) return;
      wb.recalc();
      run();
    })();
  }

  private hide(kind: 'row' | 'col', hide: boolean): void {
    const v = this.view;
    this.edit(hide ? (kind === 'row' ? 'Hide Rows' : 'Hide Columns') : (kind === 'row' ? 'Show Hidden Rows' : 'Show Hidden Columns'), (sh) => {
      for (const R of lineAreas(v.areas(), kind)) if (kind === 'row') {
        if (hide) for (let r = R.r1, end = this.reachOf(R, 'row'); r <= end; r++) sh.setRowHidden(r, true);
        else {
          for (const r of [...sh.hiddenRows.keys()]) if (r >= R.r1 && r <= R.r2) sh.setRowHidden(r, false);
          openShownGroups(sh, 'row');
          // (a row made 0 pixels high is out of sight too: it has the standard height again)
          for (const [r, px] of [...sh.rowHeights]) if (px === 0 && r >= R.r1 && r <= R.r2) sh.setRowHeight(r, undefined);
        }
      } else {
        if (hide) for (let c = R.c1, end = this.reachOf(R, 'col'); c <= end; c++) sh.setColHidden(c, true);
        else {
          for (const c of [...sh.hiddenCols.keys()]) if (c >= R.c1 && c <= R.c2) sh.setColHidden(c, false);
          openShownGroups(sh, 'col');
          for (const [c, px] of [...sh.colWidths]) if (px === 0 && c >= R.c1 && c <= R.c2) sh.setColWidth(c, undefined);
        }
      }
    });
  }

  /** The last row (column) a command on whole rows (columns) reaches; says so when that stops short of the selection's end. */
  private reachOf(R: Range, kind: 'row' | 'col', s: Sheet = this.view.sheet!): number {
    const used = kind === 'row' ? s.lastRow : s.lastCol;
    const end = lastLine(R, kind, used);
    if (cutShort(R, kind, used)) {
      const n = end - (kind === 'row' ? R.r1 : R.c1) + 1;
      this.host.flash(`Only the first ${n.toLocaleString('en-US')} ${kind === 'row' ? 'rows' : 'columns'} selected are changed. Select the rest again to change those too.`, 6000);
    }
    return end;
  }

  /** Ctrl+D: the top row of each block selected copied down it (or the cell above, for a block of one row). */
  private fillDown(): void {
    const v = this.view;
    const s = v.sheet!;
    // (only a selection that runs to the end of the sheet is cut down to the cells in use: cells selected below the data are filled)
    const areas = v.areas().map((a) => usedPart(a, Math.max(s.lastRow, s.lastDataRow), s.lastCol));
    // (rows a filter hides are neither filled nor copied from: the top row is the first one showing)
    const out = s.filteredOut();
    const fills = areas.flatMap((R) => {
      let top = R.r1;
      if (R.r1 === R.r2) {
        top--;
        while (top >= 0 && out(top)) top--;
        if (top < 0) return [];
      } else {
        while (top < R.r2 && out(top)) top++;
        if (top === R.r2) return [];
      }
      return [{ src: { ...R, r1: top, r2: top }, dst: { ...R, r1: top } }];
    });
    this.fillEach('Fill Down', areas, fills);
  }

  private fillRight(): void {
    const v = this.view;
    const s = v.sheet!;
    const areas = v.areas().map((a) => usedPart(a, Math.max(s.lastRow, s.lastDataRow), s.lastCol));
    this.fillEach('Fill Right', areas, areas.flatMap((R) => {
      if (R.c1 === R.c2 && R.c1 === 0) return [];
      const dst = R.c1 === R.c2 ? { ...R, c1: R.c1 - 1 } : R;
      return [{ src: { ...dst, c2: dst.c1 }, dst }];
    }));
  }

  /** Each block selected filled from its own first cells, in one step; none of them when one can't be, which is said. */
  private fillEach(label: string, areas: Range[], fills: { src: Range; dst: Range }[]): void {
    const s = this.view.sheet!;
    if (areas.reduce((n, R) => n + (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1), 0) > MAX_CELLS) {
      this.host.flash('That is too many cells to fill at once: select fewer.', 6000);
      return;
    }
    // (from the top, or the left for Fill Right, whichever was selected first: a block that touches another goes on from it)
    const down = label === 'Fill Down', order = [...fills].sort((a, b) => (down ? a.dst.r1 - b.dst.r1 || a.dst.c1 - b.dst.c1 : a.dst.c1 - b.dst.c1 || a.dst.r1 - b.dst.r1));
    if (!fills.length || fillsOnSpill(s, order, down).some((hit) => this.refusesSpill(hit))) return;
    this.edit(label, (sh) => { for (const { src, dst } of order) sh.fill(src, dst); });
  }

  /** Alt+=: SUM of the numbers above the cell (or to its left), ready to check and press Enter. */
  private autoSum(): void {
    const v = this.view;
    const s = v.sheet!;
    const { r, c } = v.sel.active;
    const num = (rr: number, cc: number) => typeof s.values.get(keyOf(rr, cc)) === 'number';
    let top = r;
    while (top > 0 && num(top - 1, c)) top--;
    if (top < r) { v.editCell(`=SUM(${cellName(top, c)}:${cellName(r - 1, c)})`); return; }
    let left = c;
    while (left > 0 && num(r, left - 1)) left--;
    if (left < c) { v.editCell(`=SUM(${cellName(r, left)}:${cellName(r, c - 1)})`); return; }
    v.editCell('=SUM(');
  }

  /** Ctrl+1: the number format box in the panel. */
  private focusFormat(): void {
    this.host.openPanel?.();
    this.renderPanel();
    const box = this.panel.querySelector<HTMLInputElement>('.cp-format');
    box?.focus();
    box?.select();
  }

  // ---------------------------------------------------------------- tables: sort, filter, freeze

  /** Does a table start with a row of headers (text over numbers or structures)? */
  private hasHeader(s: Sheet, R: Range): boolean {
    if (s.filter && s.filter.range.r1 === R.r1) return true;
    if (R.r2 === R.r1) return false;
    let text = 0, other = 0;
    for (let c = R.c1; c <= R.c2; c++) {
      const v = s.values.get(keyOf(R.r1, c));
      if (s.cell(R.r1, c)?.structure) return false;
      // (a SMILES left as text over structures or more SMILES, CCO say, is the first compound)
      if (typeof v === 'string' && writtenAsSmiles(v) && !s.styleAt(R.r1, c)?.bold) {
        const below = s.values.get(keyOf(R.r1 + 1, c));
        if (s.cell(R.r1 + 1, c)?.structure || (typeof below === 'string' && writtenAsSmiles(below, true))) return false;
      }
      if (typeof v === 'string' && v) text++;
      else if (v !== undefined && v !== null) other++;
    }
    if (!text || other) return false;
    // the row below holds something other than text somewhere, or this row is bold
    for (let c = R.c1; c <= R.c2; c++) {
      const v = s.values.get(keyOf(R.r1 + 1, c));
      if (s.cell(R.r1 + 1, c)?.structure || (v !== undefined && v !== null && typeof v !== 'string')) return true;
    }
    return !!s.styleAt(R.r1, R.c1)?.bold || s.colDefs.size > 0;
  }

  /** The table around the active cell: its rows of data (without headers) and columns. */
  private tableAt(at?: { range: Range; active: { r: number; c: number } }): { data: Range; header: number | null } | null {
    const v = this.view;
    const s = v.sheet!;
    // (the selection now, or one remembered from before)
    const { r, c } = (at ?? v.sel).active;
    const R = (at ?? v.sel).range;
    const rows = s.filterRows();
    const one = R.r1 === R.r2 && R.c1 === R.c2;
    const own = s.tableAt(r, c);
    // a block that reaches into a formatted table's columns takes all of them, so no row of the table is split
    const wholeTables = (block: Range): Range => {
      const t = s.tables.find((t) => rangesOverlap(t.range, block) && (t.range.c1 < block.c1) !== (t.range.c2 > block.c2));
      return t ? wholeTables({ ...block, c1: Math.min(block.c1, t.range.c1), c2: Math.max(block.c2, t.range.c2) }) : block;
    };
    // the records of a formatted table in the rows asked about: under its header row, above its
    // Total Row (which is not sorted into them), and only as far as its last record with something
    // in it (a table formatted far past its records, even to the foot of the sheet, has only blank
    // rows below them, which stay where they are). A table with no records yet gives no rows of
    // data, but still its header row (for Freeze Header Row)
    const records = (t: TableDef, rows: { r1: number; r2: number }) => {
      const r1 = Math.max(rows.r1, t.header ? t.range.r1 + 1 : t.range.r1);
      const r2 = Math.min(rows.r2, t.totals ? t.range.r2 - 1 : t.range.r2);
      const data = { r1, c1: t.range.c1, r2, c2: t.range.c2 };
      const used = r2 >= r1 ? s.clipToValues(data) : null;
      return { data: { ...data, r2: used ? used.r2 : r1 - 1 }, header: t.header && rows.r1 <= t.range.r1 ? t.range.r1 : null };
    };
    const inFilter = !!s.filter && !!rows && inRange({ ...s.filter.range, r2: rows.r2 }, r, c);
    // a selection that reaches past the filtered columns, or a cell beside them: the filter's records, with
    // every filtered column and the columns beside them, so each row keeps its cells
    if (s.filter && rows && !(one && (inFilter || own))) {
      const F = s.filter.range;
      const block = one ? s.currentRegion(r, c) : s.chartableIn(R);
      if (block && rangesOverlap(block, { ...F, r2: Math.max(F.r1, rows.r2) }) && (!inFilter || block.c1 < F.c1 || block.c2 > F.c2)) {
        const r2 = Math.min(rows.r2, Math.max(F.r2, block.r2, s.currentRegion(F.r1, F.c1).r2));
        const data = wholeTables({ r1: rows.r1, c1: Math.min(F.c1, block.c1), r2, c2: Math.max(F.c2, block.c2) });
        const beside = s.tables.filter((t) => rangesOverlap(t.range, data));
        // (more than one table, a table whose own header row is among the records, or records past a Total Row:
        // sorted together they would run into each other)
        if (beside.length > 1 || beside.some((t) => (t.header && t.range.r1 >= data.r1) || (t.totals && t.range.r2 < data.r2))) return null;
        if (beside[0]?.totals) data.r2 = Math.min(data.r2, beside[0].range.r2 - 1);
        const used = data.r2 >= data.r1 ? s.clipToValues(data) : null;
        return { data: { ...data, r2: used ? used.r2 : data.r1 - 1 }, header: F.r1 };
      }
    }
    if (s.filter && rows && inFilter) {
      // (a table under a title, both filtered: its header row is no record; a cell of the table means the table's own, where the
      // filter has no column beside it, whose cells would stay behind)
      const H = { ...s.filter.range, r2: rows.r2 }, under = s.tables.some((t) => t.header && t.range.r1 > H.r1 && rangesOverlap(t.range, H));
      if (under) return own && one && own.range.c1 <= H.c1 && own.range.c2 >= H.c2 ? records(own, own.range) : null;
      // (as far as its last record with something in it, as for a table below)
      const data = { r1: rows.r1, c1: s.filter.range.c1, r2: rows.r2, c2: s.filter.range.c2 };
      const used = rows.r2 >= rows.r1 ? s.clipToValues(data) : null;
      return { data: { ...data, r2: used ? used.r2 : rows.r1 - 1 }, header: s.filter.range.r1 };
    }
    if (own && one) return records(own, own.range);
    // (a selection running past the cells in use as far as its last filled cell; nothing to sort on a blank sheet)
    let region = one ? s.currentRegion(r, c) : s.chartableIn(R);
    if (region) region = wholeTables(region);
    if (!region || region.r2 < region.r1 || (region.r1 === region.r2 && region.c1 === region.c2 && !s.values.has(keyOf(r, c)))) return null;
    // the table the block reaches into, wherever the selection started (a drag from below it)
    const tables = s.tables.filter((t) => rangesOverlap(t.range, region!));
    if (tables.length > 1) return null;
    const t = tables[0];
    if (t && region.c1 >= t.range.c1 && region.c2 <= t.range.c2) return records(t, region);
    if (t?.totals && region.r1 <= t.range.r2 && region.r2 >= t.range.r2) {
      // a block wider than the table, as far as its Total Row: its rows above the Total Row, every
      // column of them, so each row keeps its cells beside the table; one reaching past the Total
      // Row would sort rows into the table and out of it (Excel refuses that too)
      if (region.r2 > t.range.r2 || region.r1 === t.range.r2) return null;
      region = { ...region, r2: t.range.r2 - 1 };
    }
    // (a block wider than a table that starts above its header row: that row would be sorted into the records)
    if (aboveTable(s, region)) return null;
    // (a block that starts at a table's top row has the table's header row, or none, as the table
    // says, not as the cells look: a header of years, or not bold, is still a header)
    const head = t && region.r1 === t.range.r1 ? !!t.header : this.hasHeader(s, region);
    return { data: { ...region, r1: head ? region.r1 + 1 : region.r1 }, header: head ? region.r1 : null };
  }

  private async sort(descending: boolean): Promise<void> {
    const v = this.view;
    const s = v.sheet!;
    // (a row still being typed in the table is sorted with it: the table is read after the typing goes in)
    if (!this.finishTyping()) return;
    const t = this.tableAt();
    if (t && t.data.r2 < t.data.r1) { this.host.flash('There are no rows of data to sort.'); return; }
    if (!t && (aboveTable(s, v.sel.range) || (s.filter && s.tables.some((x) => x.header && x.range.r1 > s.filter!.range.r1 && rangesOverlap(x.range, s.filter!.range))))) { this.host.flash(SORT_ABOVE, 8000); return; }
    if (!t || t.data.r2 <= t.data.r1) { this.host.flash('Click in a table (or select the rows) to sort it.'); return; }
    if (s.sortStopped(t.data)) { this.host.flash(SORT_MERGED, 6000); return; }
    const col = Math.min(Math.max(v.sel.active.c, t.data.c1), t.data.c2);
    const ready = this.sortReady(s, [{ ...t.data, c1: col, c2: col }]);
    if (ready !== true && !(await ready)) return;
    // (the sheet may have changed meanwhile: the sort is of the sheet it was asked on)
    if (!this.editSheet(s, descending ? 'Sort Largest to Smallest' : 'Sort Smallest to Largest', (sh) => sh.sort(t.data, [{ col, descending }]))) return;
    const what = s.cell(t.data.r1, col)?.structure ? ' (structures by molecular weight)' : '';
    this.host.flash(`Sorted ${rowCount(t.data.r2 - t.data.r1 + 1 - s.filteredRows(t.data))} by column ${colName(col)}${what}.`);
  }

  /** Whether the cells sorted by have their values: structures sort by their weight, and formulas of them by their result, either of which may still be being worked out (waited for; false, and said, when they can't be had). */
  private sortReady(s: Sheet, by: Range[]): true | Promise<boolean> {
    const structures = by.some((R) => s.keysIn(R).some((k) => s.cells.get(k)?.structure));
    if (!structures && !by.some((R) => busyIn(s, R))) return true;
    const what = structures ? 'the structures\' weights' : 'the values';
    return (async () => {
      if (!structures) this.host.flash('Calculating the values before the rows are sorted…', 30000);
      const got = await this.settledValues(s, () => by.some((R) => busyIn(s, R)));
      // (a change made meanwhile, such as a row put in above, can have moved the rows found before the wait)
      if (got === 'changed') { this.host.flash(`The workbook changed while ${what} were being calculated, so the rows were not sorted. Sort them again.`, 8000); return false; }
      // (a failed engine gives every structure an error: sorted by those, the rows would only be shuffled)
      const why = this.chem.failure();
      if (why || got === 'busy') { this.host.flash(`${why ? `${why} ` : ''}The rows were not sorted, because ${what} could not be calculated.`, 10000); return false; }
      return true;
    })();
  }

  /** Wait for chemistry results: whether they are in, the workbook was changed meanwhile, or `busy` still says some are missing. */
  private async settledValues(s: Sheet, busy: () => boolean): Promise<'in' | 'changed' | 'busy'> {
    const wb = s.wb;
    wb.recalc();
    const mark = wb.historyMark;
    // (one result can ask for another: a few rounds)
    for (let round = 0; round < 20; round++) {
      await this.chem.settled();
      if (!sameMark(mark, wb.historyMark)) return 'changed';
      wb.recalc();
      if (!this.chem.busy || !busy()) break;
    }
    return this.chem.busy && busy() ? 'busy' : 'in';
  }

  private columnHasStructures(s: Sheet, col: number, R: Range): boolean {
    for (let r = R.r1; r <= Math.min(R.r2, s.lastRow); r++) if (s.cell(r, col)?.structure) return true;
    return false;
  }

  private toggleFilter(): void {
    const v = this.view;
    const s = v.sheet!;
    if (s.filter) {
      // (a table keeps its filter buttons, as Excel makes tables: the file says the filter is off)
      if (!this.edit('Filter Off', (sh) => sh.setFilter(null))) return;
      this.host.flash('Filter off: the rows it hid show again.');
      return;
    }
    const { r, c } = v.sel.active;
    const R = v.sel.range;
    // (a selection running past the cells in use as far as its last filled cell; nothing to filter on a blank sheet)
    let region = R.r1 !== R.r2 || R.c1 !== R.c2 ? s.chartableIn(R) : s.listRegion(r, c);
    if (!region || (region.r1 === region.r2 && !s.values.has(keyOf(r, c)))) { this.host.flash('Click in a table to filter it.'); return; }
    // a table without a header row gets its filter buttons on the first row anyway (as in Excel)
    region = { ...region };
    if (!this.edit('Filter', (sh) => { sh.setFilter({ range: region, conditions: {} }); sh.setTableButtons(region, true); })) return;
    this.host.flash('Filter on: use the buttons in the header row to choose which rows show.');
  }

  /** The table a filter on a column would be turned on for: null (said so) when the active cell is in none. */
  private filterRegion(col: number): Range | null {
    const v = this.view;
    const s = v.sheet!;
    const region = s.listRegion(v.sel.active.r, col);
    if (region.r1 === region.r2 && !s.values.has(keyOf(v.sel.active.r, col))) { this.host.flash('Click in a table to filter it.'); return null; }
    return region;
  }

  /** Apply a condition once its answers are in (properties and substructure matches come from the engine). */
  /** (`start`: the filter is turned on for this table in the same step, unless the workbook changed since `mark`.) */
  private async setCondition(col: number, cond: Condition | null, start?: { range: Range; mark: Workbook['historyMark'] }): Promise<void> {
    const s = this.view.sheet!;
    // (the column, should columns go in or out before it while its answers come)
    const place = s.follow(0, col, true);
    try { await this.conditionAt(place, col, cond, start); } finally { place.stop(); }
  }

  private async conditionAt(place: ReturnType<Sheet['follow']>, col: number, cond: Condition | null, start?: { range: Range; mark: Workbook['historyMark'] }): Promise<void> {
    const s = this.view.sheet!;
    // (a value still being typed is filtered as it will be: the rows are read after it goes in)
    if ((!s.filter && !start) || !this.finishTyping()) return;
    if (cond) {
      this.book!.recalc();
      const rows = s.filterRows(start?.range)!;
      for (let r = rows.r1; r <= rows.r2; r++) s.passes(r, col, cond);
      if (this.chem.busy) this.host.flash('Finding which rows match…', 2000);
      await this.chem.settled();
      if (this.view.sheet !== s || !this.book) return;
      this.book.recalc();
    }
    if (this.view.sheet !== s) return;
    if (start && !sameMark(start.mark, s.wb.historyMark)) { this.host.flash('The workbook changed meanwhile, so the filter was not turned on. Try again.', 8000); return; }
    if (!start) {
      const F = s.filter?.range;
      if (!place.at || !F || place.at.col < F.c1 || place.at.col > F.c2) { this.host.flash('The column was deleted or its filter turned off meanwhile, so nothing was filtered.', 6000); return; }
      col = place.at.col;
    }
    if (!this.edit(cond ? 'Filter' : 'Clear Filter', (sh) => {
      if (!start) { sh.setCondition(col, cond); return; }
      sh.setFilter({ range: start.range, conditions: cond ? { [col]: cond } : {} });
      sh.setTableButtons(start.range, true);
    })) return;
    const rows = s.filterRows();
    if (rows && cond) {
      let shown = 0;
      for (let r = rows.r1; r <= rows.r2; r++) if (!s.hiddenRows.has(r)) shown++;
      // rows this search could not tell (the engine's reason, if it gave one, as a sentence of its own)
      let untold = 0;
      if (cond.kind === 'substructure') for (let r = rows.r1; r <= rows.r2; r++) if (s.passes(r, col, cond) === null) untold++;
      const total = rowsShow(shown, rows.r2 - rows.r1 + 1);
      if (untold) {
        const why = cond.kind === 'substructure' ? this.chem.substructureError(cond.query)?.trim() : undefined;
        const reason = why ? ` ${why}${/[.!?]$/.test(why) ? '' : '.'}` : '';
        this.host.flash(`${total} ${untold === 1 ? '1 structure' : `${untold} structures`} couldn't be searched, so ${untold === 1 ? 'its row still shows' : 'their rows still show'}.${reason}`, 8000);
      } else this.host.flash(total);
    }
  }

  private filterByStructure(col: number): void {
    const s = this.view.sheet!;
    if (!this.finishTyping()) return;
    // (nothing changes until a part is drawn: the filter is turned on with its condition, as one step)
    const on = s.filter && col >= s.filter.range.c1 && col <= s.filter.range.c2 ? s.filter : null;
    const range = on ? on.range : this.filterRegion(col);
    if (!range) return;
    const rows = s.filterRows(range)!;
    if (!this.columnHasStructures(s, col, { r1: rows.r1, c1: col, r2: rows.r2, c2: col })) {
      this.host.flash(`Column ${colName(col)} has no structures to search. Click in the column of structures first.`, 6000);
      return;
    }
    const old = on?.conditions[col];
    const start = on ? undefined : { range, mark: s.wb.historyMark };
    const place = s.follow(0, col, true);
    this.host.editStructure(old?.kind === 'substructure' ? old.query : null, `Draw the part to look for in column ${colName(col)}`, (c) => {
      place.stop();
      if (!c || this.view.sheet !== s) return;
      const now = place.at?.col;
      if (now === undefined) { this.host.flash('The column was deleted meanwhile, so nothing was filtered.', 6000); return; }
      if (!c.atoms.length) { if (old) void this.setCondition(now, null); return; }
      void this.setCondition(now, { kind: 'substructure', query: c }, start);
    }, true);
  }

  private freezeHeader(): void {
    const v = this.view;
    const s = v.sheet!;
    if (s.frozen.rows) {
      const back = v.keepPlaceForFreeze(0, s.frozen.cols);
      if (!this.edit('Unfreeze', (sh) => sh.setFrozen(0, sh.frozen.cols, 0, sh.frozen.left ?? 0))) return;
      back();
      return;
    }
    const t = this.tableAt();
    const rows = t?.header !== null && t?.header !== undefined ? t.header + 1 : Math.max(1, v.sel.active.r);
    // (as Freeze Panes: on a sheet scrolled down, from the top row in view)
    const vt = v.viewTopLeft().r;
    const top = rows > vt ? vt : 0;
    if (!v.roomToFreeze(rows, s.frozen.cols, top, s.frozen.left ?? 0)) { this.host.flash(`Freezing rows ${top + 1}–${rows} would fill the window with frozen rows. Try Split, or Freeze Top Row, instead.`, 8000); return; }
    const place = v.keepPlaceForFreeze(rows, s.frozen.cols);
    if (!this.edit('Freeze Header Row', (sh) => { sh.setSplit(null); sh.setFrozen(rows, sh.frozen.cols, top, sh.frozen.left ?? 0); })) return;
    place();
    this.host.flash(rows - top === 1 ? `Row ${rows} stays in view as you scroll.` : `Rows ${top + 1}–${rows} stay in view as you scroll.`);
  }

  // ---------------------------------------------------------------- the filter button on a header

  private filterMenu(col: number, at: { x: number; y: number }): void {
    const s = this.view.sheet!;
    const f = s.filter;
    if (!f) return;
    dismissPopupMenu();
    const m = document.createElement('div');
    m.className = 'menu popup-menu filter-menu';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', `Filter column ${colName(col)}`);
    const rows = s.filterRows()!;
    const cond = f.conditions[col];
    const btn = (label: string, fn: () => void, cls = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (cls) b.className = cls;
      b.addEventListener('click', () => { m.remove(); fn(); });
      return b;
    };
    m.append(
      btn('Sort Smallest to Largest', () => { this.view.selectCell(rows.r1, col); void this.sort(false); }),
      btn('Sort Largest to Smallest', () => { this.view.selectCell(rows.r1, col); void this.sort(true); }),
      document.createElement('hr'),
    );
    const structures = this.columnHasStructures(s, col, { r1: rows.r1, c1: col, r2: rows.r2, c2: col });
    if (structures) {
      m.append(btn(cond?.kind === 'substructure' ? 'Change the Part Searched For…' : 'Rows Whose Structure Contains…', () => this.filterByStructure(col)));
    }
    // a test on the value: MW < 500
    const test = document.createElement('div');
    test.className = 'fm-test';
    const op = document.createElement('select');
    for (const [v, l] of [['<', 'less than'], ['<=', 'at most'], ['>', 'more than'], ['>=', 'at least'], ['=', 'equal to'], ['<>', 'not equal to'], ['contains', 'containing']] as const) op.add(new Option(l, v));
    const val = document.createElement('input');
    val.type = 'text';
    val.size = 8;
    val.setAttribute('aria-label', 'Value');
    if (cond?.kind === 'compare') { op.value = cond.op; val.value = cond.typed ?? filterText(s, rows, col, cond.value); }
    if (cond?.kind === 'contains') { op.value = 'contains'; val.value = cond.text; }
    const go = document.createElement('button');
    go.type = 'button';
    go.textContent = 'Show';
    const apply = () => {
      const text = val.value.trim();
      if (!text) return;
      const condition: Condition = op.value === 'contains' ? { kind: 'contains', text }
        : filterTest(s, rows, col, op.value as CompareOp, text);
      const error = filterConditionError(condition);
      if (error) {
        this.host.flash(`${error}. Use fewer * in the filter value.`, 6000);
        val.focus();
        return;
      }
      m.remove();
      void this.setCondition(col, condition);
    };
    go.addEventListener('click', apply);
    val.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    const lab = document.createElement('span');
    lab.textContent = 'Rows with values';
    test.append(lab, op, val, go);
    m.append(test);
    // the values in the column, to tick
    if (!structures) {
      const seen = new Map<string, number>();
      for (let r = rows.r1; r <= rows.r2; r++) {
        const t = s.shownText(r, col);
        seen.set(t, (seen.get(t) ?? 0) + 1);
      }
      const list = document.createElement('div');
      list.className = 'fm-values';
      const allowed = cond?.kind === 'values' ? new Set(cond.allowed) : null;
      const boxes: HTMLInputElement[] = [];
      // (one collator for them all: localeCompare makes its own for each pair, 16 s for 200,000 texts)
      const order = new Intl.Collator(undefined, { numeric: true });
      const everyValue = [...seen.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : order.compare(a, b)));
      // a long list shows its first values; the others have no box: they follow (Select All)
      const sorted = everyValue.slice(0, FILTER_LIST_MAX);
      const listed = new Set(sorted);
      const all = document.createElement('label');
      const allBox = document.createElement('input');
      allBox.type = 'checkbox';
      allBox.checked = !allowed;
      all.append(allBox, ' (Select All)');
      let allTouched = false;
      allBox.addEventListener('change', () => { allTouched = true; boxes.forEach((b) => { b.checked = allBox.checked; }); });
      list.append(all);
      if (everyValue.length > sorted.length) {
        const more = document.createElement('p');
        more.className = 'muted';
        more.textContent = `The first ${sorted.length} of ${everyValue.length} values are listed. The others are shown while (Select All) is checked, unless another filter hides them.`;
        list.append(more);
      }
      for (const t of sorted) {
        const l = document.createElement('label');
        const b = document.createElement('input');
        b.type = 'checkbox';
        b.value = t;
        b.checked = !allowed || allowed.has(t);
        boxes.push(b);
        l.append(b, ` ${t === '' ? '(Blanks)' : t}`);
        list.append(l);
      }
      const ok = btn('Apply', () => {
        // the values not listed are not in a box: they follow (Select All), or an earlier choice if it was left alone
        const picked = boxes.filter((b) => b.checked).map((b) => b.value);
        const unlisted = everyValue.filter((t) => !listed.has(t) && (allTouched ? allBox.checked : !allowed || allowed.has(t)));
        const everyThing = picked.length === boxes.length && unlisted.length === everyValue.length - sorted.length;
        void this.setCondition(col, everyThing ? null : { kind: 'values', allowed: [...picked, ...unlisted] });
      }, 'primary');
      m.append(list, ok);
    }
    if (cond) m.append(document.createElement('hr'), btn(`Clear Filter from Column ${colName(col)}`, () => void this.setCondition(col, null)));
    m.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.append(m);
    m.style.left = `${Math.max(4, Math.min(at.x, innerWidth - m.offsetWidth - 4))}px`;
    m.style.top = `${Math.max(4, Math.min(at.y, innerHeight - m.offsetHeight - 4))}px`;
    closeOutside(m);
    val.focus();
  }

  // ---------------------------------------------------------------- chemistry

  /**
   * Does the cell hold part of an array another cell's formula spilled? Then no command puts a structure
   * there (it would block the whole array, #SPILL!), and this says why.
   */
  private refusesInSpill(s: Sheet, r: number, c: number): boolean {
    const cell = s.cell(r, c);
    const spill = cell?.input || cell?.structure ? null : s.spillAt(r, c);
    if (!spill || spill.blocked) return false;
    this.host.flash(spillText({ row: r, col: c, from: spill }), 6000);
    return true;
  }

  /** A structure would go into a spilled array (spill-guard): says why it doesn't. */
  private refusesSpill(hit: SpillHit | null): boolean {
    if (hit) this.host.flash(spillText(hit), 6000);
    return !!hit;
  }

  /** Is this a cell a structure made elsewhere can't be put into (pasted, inserted or read from a name)? Says why when so. */
  private refusesStructure(s: Sheet, r: number, c: number): boolean {
    // (a structure already there can be replaced, as by Draw Structure)
    if (!s.cell(r, c)?.structure && inPropertyRows(s, r, c)) { this.host.flash('This column calculates a property: put structures in the column of structures.'); return true; }
    return this.refusesInSpill(s, r, c);
  }

  /**
   * The cell a structure drawn at (r, c) goes in: a merged block's top-left one. Null, said why, when
   * it holds something a drawing would replace (a value, a formula, a calculated or spilled value).
   */
  private cellToDrawIn(s: Sheet, r: number, c: number): { r: number; c: number } | null {
    const m = s.mergeAt(r, c);
    if (m) { r = m.r1; c = m.c1; }
    const cell = s.cell(r, c);
    // (only the rows a property column works out: its header and the cells above it are ordinary cells)
    const calculated = !cell?.structure && !!s.defAt(r, c);
    if (this.refusesInSpill(s, r, c)) return null;
    if (!cell?.structure && (cell?.input || calculated)) {
      // (Delete does nothing to a value its column works out, and brings one back where something is typed over it)
      this.host.flash(calculated || inPropertyRows(s, r, c) ? `${cellName(r, c)} holds ${calculated ? 'a calculated value' : 'text or a number'}, and its column calculates a property: put structures in the column of structures.`
        : `${cellName(r, c)} holds text or a number: press Delete first to draw a structure there.`, 6000);
      return null;
    }
    return { r, c };
  }

  /** Open the drawing tools on a cell's structure (or a new one). */
  drawStructure(row: number, col: number): void {
    const v = this.view;
    const s = v.sheet;
    const wb = this.book;
    if (!s || !wb || !this.finishTyping()) return;
    const at = this.cellToDrawIn(s, row, col);
    if (!at) return;
    let { r, c } = at;
    const cell = s.cell(r, c), place = s.follow(r, c), holds = (k: number) => s.cells.get(k)?.structure === cell?.structure;
    // (the copies there are of it, wherever they go meanwhile: the drawing is none of theirs)
    const copies = cell?.structure ? [...s.cells.keys()].filter((k) => holds(k) && k !== keyOf(r, c)).map((k) => s.follow(rowOf(k), colOf(k))) : [];
    // (those made while the drawing window is open too)
    const unwatch = cell?.structure ? s.watchCopies((row, col, st) => { if (st === cell.structure) copies.push(s.follow(row, col)); }) : () => {};
    const stop = () => { unwatch(); for (const p of [place, ...copies]) p.stop(); };
    this.host.editStructure(cell?.structure?.contents ?? null, `Structure in ${cellName(r, c)}${wb.sheets.length > 1 ? ` (${s.name})` : ''}`, (contents) => {
      // (nor on a sheet deleted while the drawing window was open)
      if (!contents || this.book !== wb || !wb.sheets.includes(s)) { stop(); return; }
      // (OK with the drawing unchanged changes nothing: a structure read from a file keeps the
      // record it was read from, one that couldn't be drawn included)
      // (rows or columns put in or taken out while it was open: the drawing goes back to the structure it came from, wherever that is now)
      // (a copy of it is another cell's, so where its own cell went comes first)
      stop();
      const now = place.at && (!cell?.structure || holds(keyOf(place.at.row, place.at.col))) ? place.at : null;
      if (place.at) { r = place.at.row; c = place.at.col; }
      const copy = new Set(copies.flatMap((p) => (p.at ? [keyOf(p.at.row, p.at.col)] : [])));
      const its = (k: number) => !!cell?.structure && holds(k) && !copy.has(k);
      if (!now && cell?.structure && !its(keyOf(r, c))) for (const k of s.cells.keys()) if (its(k)) { r = rowOf(k); c = colOf(k); break; }
      // (its cell was deleted meanwhile: never over what has moved there, but in the first empty cell to the right, and that is said)
      const gone = !place.at && !its(keyOf(r, c));
      if (gone) {
        if (isBlankDrawing(contents)) { v.focus(); return; }
        ({ row: r, col: c } = place.last);
        const under = s.underMerge({ r1: r, c1: c, r2: r, c2: MAX_COLS - 1 });
        const taken = (col: number) => s.hiddenCols.has(col) || cellHoldsContent(s.cell(r, col)) || s.values.has(keyOf(r, col)) || under(r, col);
        while (c < MAX_COLS - 1 && taken(c)) c++; // bounded: a sheet has MAX_COLS columns
        if (taken(c)) { this.host.flash('The cell for this structure was deleted while the drawing window was open, and its row has no empty cell.', 9000); return; }
      }
      const was = s.cell(r, c)?.structure;
      // (nor does an empty drawing where there is no structure to take away: what was typed there meanwhile stays)
      if (!was && isBlankDrawing(contents)) { v.selectCell(r, c); v.focus(); return; }
      if (!(was && was === cell?.structure && structurePrint(contents, true) === structurePrint(was.contents, true))) {
        // (an array can have spilled into the cell while the drawing window was open: the drawing is kept, and what it stops is said)
        // (or something typed into the cell from another window or by an answer that came in: said, as Undo brings it back)
        const typed = isBlankDrawing(contents) || cell?.input === s.cell(r, c)?.input ? '' : s.cell(r, c)?.input ?? '';
        const spill = isBlankDrawing(contents) ? null : s.spillAt(r, c), stops = !!spill && !spill.blocked && (spill.row !== r || spill.col !== c);
        // (only a warning ignored: the record it was read from still goes back into an SD file as it was)
        const source = was?.source && structurePrint(contents) === was.source.print ? was.source : undefined;
        wb.edit(cell?.structure ? 'Change Structure' : 'Draw Structure', () => s.setStructure(r, c, isBlankDrawing(contents) ? null : contents, source), { sheet: s, sel: { r1: r, c1: c, r2: r, c2: c } });
        if (gone) this.host.flash(`The cell for this structure was deleted while the drawing window was open, so the structure is in ${cellName(r, c)}.`, 9000);
        else if (stops) this.host.flash(`The structure in ${cellName(r, c)} is in the way of the array from ${cellName(spill.row, spill.col)}, which now shows #SPILL!. Undo, or move the structure to another cell.`, 9000);
        else if (typed) this.host.flash(`The structure replaced what was typed in ${cellName(r, c)} while the drawing window was open. Undo brings it back.`, 9000);
      }
      v.selectCell(r, c);
      v.focus();
    });
  }

  /**
   * Is a cell of these rows part of an array that goes on into column `col` from the one before? A column
   * of structures put in there would block the whole array, the names in it included. Says why when so.
   */
  private refusesColumnInSpill(s: Sheet, rows: readonly { r: number }[], col: number): boolean {
    for (const { r } of rows) {
      const spill = this.spillAcross(s, r, col);
      if (!spill) continue;
      this.host.flash(`The names are part of an array from ${cellName(spill.row, spill.col)} that goes on into column ${colName(col)}, where the structures would go: copy the names, paste their values in another column, and try again there.`, 9000);
      return true;
    }
    return false;
  }

  /** Does a merged block over these rows reach over column `col` and the one before? A column put in there would widen it. Says so. */
  private refusesColumnInMerge(s: Sheet, r1: number, r2: number, col: number): boolean {
    if (!mergedAcross(s, col, r1, r2)) return false;
    this.host.flash('A merged cell is in the way of the new column. Unmerge it, then try again.', 8000);
    return true;
  }

  /** The array that fills both this cell and the one to its left, if one does: a column put in here would cut it. */
  private spillAcross(s: Sheet, r: number, col: number): ReturnType<Sheet['spillAt']> {
    const spill = s.spillAt(r, col);
    return spill && !spill.blocked && spill.col < col ? spill : null;
  }

  /**
   * Structure from Name or SMILES: with text cells selected, each name (or SMILES) is drawn in a
   * new column to the right; otherwise a box asks for one, drawn in the active cell.
   */
  private async structureFromName(): Promise<void> {
    const v = this.view;
    const s = v.sheet!;
    const wb = this.book!;
    // (a name still being typed in a cell is read as one: it goes in first, as Enter would put it; typing its rule refused stays)
    if (!this.finishTyping()) return;
    const style = wb.drawingStyle;
    const R = s.clip(v.sel.range) ?? v.sel.range;
    const texts: { r: number; c: number; text: string }[] = [];
    if (R.c1 === R.c2) {
      for (let r = R.r1; r <= Math.min(R.r2, s.lastRow); r++) {
        const val = s.values.get(keyOf(r, R.c1));
        if (typeof val === 'string' && val.trim() && !s.cell(r, R.c1)?.structure) texts.push({ r, c: R.c1, text: clipboardChemistryText(val) });
      }
    }
    if (texts.length) {
      // (the structures go in a column of their own beside the names: not when that pushes cells off the sheet)
      if (R.c1 + 1 >= MAX_COLS || s.insertLosesData('col', R.c1 + 1, 1)) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
      if (this.refusesColumnInSpill(s, texts, R.c1 + 1) || this.refusesColumnInMerge(s, texts[0].r, texts[texts.length - 1].r, R.c1 + 1)) return;
      // a header (a word over names) is left alone when the column has several names
      this.host.flash(`Reading ${texts.length} name${texts.length > 1 ? 's' : ''}…`, 30000);
      const got: { r: number; contents: Contents }[] = [];
      const missed: string[] = [];
      // (what reading them said, each once with its cells: a 3D structure laid flat; and the atom lists
      // read as their first element, added up over the cells)
      const said: CellNotes = new Map(), query: QueryCounts = {};
      for (const t of texts) {
        const res = await this.host.toStructure(t.text, style);
        if ('error' in res) missed.push(t.text);
        else { got.push({ r: t.r, contents: res.contents }); noteInto(said, query, res, texts.length > 1 ? cellName(t.r, t.c) : null); }
      }
      const notes = notesOf(said, query);
      if (!got.length) { this.host.flash(`None of these could be read as names or SMILES: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? '…' : ''}`, 9000); return; }
      const col = R.c1 + 1;
      // (the names may have moved meanwhile, by a sort or a row put in above them, or been typed
      // over: the structures are put beside them only while each row still holds its name. Typing
      // still open in the sheet goes in first, as the edit below would put it in)
      if (wb === this.book && s === v.sheet) v.commitEdit();
      const moved = texts.some((t) => {
        const value = s.values.get(keyOf(t.r, t.c));
        return !!s.cell(t.r, t.c)?.structure || typeof value !== 'string' || clipboardChemistryText(value) !== t.text;
      });
      if (moved) { this.host.flash('The names changed while they were being read, so no structures were drawn. Select the names and try again.', 8000); return; }
      // (nor when an array has spilled there, or something was put in the sheet's last column, meanwhile)
      if (s.insertLosesData('col', col, 1)) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
      if (this.refusesColumnInSpill(s, texts, col) || this.refusesColumnInMerge(s, texts[0].r, texts[texts.length - 1].r, col)) return;
      // (an array's row over the names is no header, and a word put into it would block the array)
      // (nor is a title merged over them and the next column)
      const headed = R.r1 > 0 && !this.spillAcross(s, R.r1 - 1, col) && !mergedAcross(s, col, R.r1 - 1, R.r1 - 1);
      // into the sheet the names were read from, even when another tab or sheet shows by now
      const wrote = this.editSheet(s, 'Structures from Names', (sh) => {
        sh.insertCols(col, 1);
        for (const g of got) sh.setStructure(g.r, col, g.contents);
        sh.setColWidth(col, 150);
        const head = headed && !texts.some((t) => t.r === R.r1 - 1) ? R.r1 - 1 : -1;
        const above = head >= 0 ? sh.values.get(keyOf(head, R.c1)) : undefined;
        if (head >= 0 && typeof above === 'string' && !sh.cell(head, col)) sh.setInput(head, col, 'Structure');
      }, R);
      if (!wrote) return;
      this.host.flash(`Drew ${got.length} structure${got.length > 1 ? 's' : ''} in column ${colName(col)}.${missed.length ? ` Not read: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? '…' : '.'}` : ''}${notes.length ? ` Note: ${notes.join(' ')}` : ''}`, missed.length || notes.length ? 9000 : 4000);
      return;
    }
    const at = this.cellToDrawIn(s, v.sel.active.r, v.sel.active.c);
    if (!at || this.refusesStructure(s, at.r, at.c)) return;
    const { r, c } = at;
    const got = await askStructureFromName({
      toStructure: (t, st) => this.host.toStructure(t, st), style, flash: (m, ms) => this.host.flash(m, ms), ms: 9000,
      ok: 'Draw', where: `Draws the structure in ${cellName(r, c)}. Names are read on this computer (OPSIN): systematic names and many common ones such as caffeine. CAS RNs are looked up on PubChem.`,
    });
    // (asked again: the sheet may have changed while the window was open)
    if (!got || !this.cellToDrawIn(s, r, c) || this.refusesStructure(s, r, c)) return;
    if (!this.editSheet(s, 'Structure from Name', (sh) => sh.setStructure(r, c, got.contents), { r1: r, c1: c, r2: r, c2: c })) return;
    if (got.notes.length) this.host.flash('Note: ' + got.notes.join(' '), 9000);
  }

  /**
   * A SMILES or name typed into a column headed "Structure" (a reagent table's) is drawn there,
   * in place of the text; elsewhere, text that is valid SMILES is (Settings ▸ Preferences ▸
   * Spreadsheets). Text that can't be read stays as it was typed.
   */
  private async typedStructure(r: number, c: number, text: string): Promise<void> {
    const s = this.view.sheet, wb = this.book;
    if (!s || !wb) return;
    const head = s.values.get(keyOf(0, c));
    const inColumn = r > 0 && typeof head === 'string' && /^structures?$/i.test(head.trim()) && !(/\s/.test(text) && !/[a-z]{3}/i.test(text));
    if (!inColumn && !smilesCandidate(text)) return;
    if (inPropertyRows(s, r, c)) return;
    const typed = contentOf(s.cell(r, c));
    const res = await this.host.toStructure(text, wb.drawingStyle, !inColumn);
    // still the same text in the same cell (nothing typed over it meanwhile, a formula that gives the same text neither)
    if ('error' in res || contentOf(s.cell(r, c)) !== typed || (() => { const v = s.values.get(keyOf(r, c)); return typeof v !== 'string' || clipboardChemistryText(v) !== text; })() || s.cell(r, c)?.structure) return;
    // (on the sheet it was typed in, which may no longer be the one showing, or be there; typing begun in the next cell goes on)
    if (!this.editSheet(s, 'Structure from Typing', (sh) => sh.setStructure(r, c, res.contents), { r1: r, c1: c, r2: r, c2: c }, true)) return;
    // (what the drawing leaves out of a CXSMILES, or what a name reader noted)
    if (res.notes.length) this.host.flash('Note: ' + res.notes.join(' '), 9000);
  }

  /** SMILES pasted as text (from Excel, a paper or a web page) is drawn in its cells, as one step that Undo takes back to the text. */
  private async pastedSmiles(s: Sheet, R: Range, skip: (row: number) => boolean = () => false): Promise<void> {
    const wb = this.book;
    if (!wb || !smilesPrefs.draw) return;
    const texts: { r: number; c: number; text: string }[] = [];
    let more = false;
    let last: number | undefined;
    // (how far the rows of the property columns go without the text just pasted in them)
    const calculated = (r: number, c: number) => {
      const d = s.colDefs.get(c);
      return !!d && r >= d.firstRow && r <= (last ??= lastRowBesides(s, R, skip));
    };
    // (the cells unseen under a merged block hold what they held before)
    const under = s.underMerge(R);
    scan: for (let r = R.r1; r <= Math.min(R.r2, s.lastRow); r++) {
      // (nothing was pasted in the rows a filter hides)
      if (skip(r)) continue;
      for (let c = R.c1; c <= Math.min(R.c2, s.lastCol); c++) {
        const cell = s.cell(r, c);
        if (cell?.structure || !cell?.input || under(r, c) || calculated(r, c)) continue;
        if (!smilesCandidate(cell.input)) continue;
        // (only the first 500 are drawn: the others stay as text)
        if (texts.length >= PASTED_SMILES_MAX) { more = true; break scan; }
        texts.push({ r, c, text: cell.input });
      }
    }
    if (!texts.length) return;
    if (more) this.host.flash(`${PASTED_SMILES_MAX} SMILES strings are being drawn; the rest stay as text. Paste them again, in parts, to draw them.`, 8000);
    const got: { r: number; c: number; text: string; contents: Contents }[] = [];
    const said: CellNotes = new Map(), query: QueryCounts = {};
    for (const t of texts) {
      const res = await this.host.toStructure(t.text, wb.drawingStyle, true);
      if (!('error' in res)) { got.push({ ...t, contents: res.contents }); noteInto(said, query, res, texts.length > 1 ? cellName(t.r, t.c) : null); }
    }
    const notes = notesOf(said, query);
    // only cells that still hold the text pasted (and only if the sheet is still there)
    const still = got.filter((g) => this.book === wb && s.cell(g.r, g.c)?.input === g.text && !s.cell(g.r, g.c)?.structure);
    if (!still.length) return;
    if (!this.editSheet(s, still.length > 1 ? 'Structures from SMILES' : 'Structure from SMILES', () => { for (const g of still) s.setStructure(g.r, g.c, g.contents); }, undefined, true)) return;
    // (each note once, however many cells it came from; the atom lists added up)
    if (notes.length) this.host.flash('Note: ' + notes.join(' '), 9000);
  }

  /**
   * Where a structure pasted now would go: the workbook, the sheet and the cell. A command that
   * reads the clipboard first takes it before the read and asks again after, so a cell or a sheet
   * chosen meanwhile is not written into. `stop` it when the paste is over.
   */
  pasteSpot(): PasteSpot {
    const { s, r, c } = this.pasteCell();
    if (!s) return { book: null, sheet: null, r, c, stop: () => {} };
    const place = s.follow(r, c);
    return { book: this.book, sheet: s, r, c, place, stop: () => { place.stop(); } };
  }

  /** The cell a structure would be pasted into now: the active one, or the first of its merged cells. */
  private pasteCell(): { s: Sheet | null; r: number; c: number } {
    const v = this.view, s = this.book ? v.sheet : null, { r, c } = v.sel.active, m = s?.mergeAt(r, c);
    return { s: s ?? null, r: m?.r1 ?? r, c: m?.c1 ?? c };
  }

  /** Whether a structure pasted now would still go where `spot` says (pasteSpot). */
  atPasteSpot(spot: PasteSpot): boolean {
    const now = this.pasteCell(), at = spot.place?.at;
    // (a row or column deleted or put in meanwhile brings another cell to the same address)
    return !!now.s && this.book === spot.book && now.s === spot.sheet && now.r === spot.r && now.c === spot.c && at?.row === spot.r && at.col === spot.c;
  }

  /** Edit > Paste Special > Paste SMILES: a SMILES string, molfile or name drawn as a structure in the active cell. */
  async structureFromText(text: string, spot?: PasteSpot): Promise<void> {
    const v = this.view;
    const s = v.sheet;
    const wb = this.book;
    if (!s || !wb || !this.finishTyping()) return;
    const m = s.mergeAt(v.sel.active.r, v.sel.active.c);
    const r = m?.r1 ?? v.sel.active.r, c = m?.c1 ?? v.sel.active.c;
    if (this.refusesStructure(s, r, c)) return;
    const was = contentOf(s.cell(r, c));
    const res = await this.host.toStructure(text, wb.drawingStyle);
    if ('error' in res) { this.host.flash(res.error, 9000); return; }
    // (another cell or sheet chosen while the engine read the text: the same refusal as for one chosen while the clipboard was read)
    if (spot && !this.atPasteSpot(spot)) { this.host.flash('The structure was not pasted: another cell or sheet is showing now. Choose the cell and try again.', 6000); return; }
    // (typed in meanwhile: what is there now stays)
    const typing = v.editing?.sheet === s && v.editing.r === r && v.editing.c === c;
    if (typing || contentOf(s.cell(r, c)) !== was) { this.host.flash(`The structure was not pasted: ${cellName(r, c)} was changed meanwhile.`, 9000); return; }
    // (the sheet may have changed during the look-up: the structure goes where it was asked for, if it still can)
    if (this.refusesStructure(s, r, c)) return;
    if (!this.editSheet(s, 'Paste Structure', (sh) => sh.setStructure(r, c, res.contents), { r1: r, c1: c, r2: r, c2: c }, true)) return;
    if (res.notes.length) this.host.flash('Note: ' + res.notes.join(' '), 9000);
  }

  /** The structure in the active cell, if it holds one. */
  /**
   * The Assistant: the selected cells as tab-separated text (structures as SMILES, as a copy
   * gives Excel), with the address of the first cell; null for a single empty cell. At most
   * 2000 cells.
   */
  selectedCellsText(): { at: string; text: string } | null {
    const v = this.view;
    const s = v.sheet;
    if (!s) return null;
    const sel = growToMerges(s, v.sel.range);
    const R = s.clip(sel) ?? { r1: sel.r1, c1: sel.c1, r2: sel.r1, c2: sel.c1 };
    // (a cell being typed in is read as typed so far: the typing goes on, and the keys stay where they are)
    const typed = v.editing?.sheet === s ? v.editing : null;
    const rows: string[][] = [];
    let n = 0;
    for (let r = R.r1; r <= R.r2 && n < 2000; r++) {
      if (s.hiddenRows.has(r)) continue;
      const line: string[] = [];
      // (a value standing in for a chemistry result the engine couldn't work out, such as IFERROR's 0, goes as its error)
      for (let c = R.c1; c <= R.c2 && n < 2000; c++, n++) { const failed = s.chemistryFailureAt(keyOf(r, c)); line.push(typed?.r === r && typed.c === c ? v.input.value : failed ? failed.code : this.cellText(s, r, c)); }
      rows.push(line);
    }
    const text = toDelimited(rows, '\t').trim();
    return text ? { at: `${cellName(R.r1, R.c1)}${R.r1 === R.r2 && R.c1 === R.c2 ? '' : ':' + cellName(R.r2, R.c2)}`, text } : null;
  }

  activeStructure(): Contents | null {
    const s = this.view.sheet;
    if (!s) return null;
    const { r, c } = this.view.sel.active;
    const m = s.mergeAt(r, c);
    return s.cell(m?.r1 ?? r, m?.c1 ?? c)?.structure?.contents ?? null;
  }

  /**
   * A molecule the chemistry engine reads (#BUSY! while it works), waited for. Undefined after saying
   * that the engine has failed, which it does at once, with the engine's own words, not after a wait.
   */
  private async readByEngine<T>(ask: () => T | CellError | null): Promise<T | CellError | null | undefined> {
    const down = () => { const why = this.chem.failure(); if (why) this.host.flash(why, 10000); return !!why; };
    if (down()) return undefined;
    let m = ask();
    if (m && isError(m) && m.code === '#BUSY!') {
      // (a slow engine is waited for, not given up on: a failed one answers every question with its error)
      this.host.flash('Calculating the pattern…', 2000);
      await this.chem.settled();
      if (down()) return undefined;
      m = ask();
    }
    return m;
  }

  /**
   * Insert > Sheet > Isotope Pattern…: a table of an ion's isotope peaks (calculated, with columns for the
   * peaks found and their error in ppm) and a chart of them as a mass spectrum.
   */
  private async isotopePattern(): Promise<void> {
    const v = this.view;
    const s = v.sheet;
    if (!s) return;
    // (a formula or SMILES still being typed in the active cell is the compound offered)
    if (!this.finishTyping()) return;
    const { r, c } = v.sel.active;
    const here = s.cell(r, c)?.structure || (typeof s.value(r, c) === 'string' && s.value(r, c) !== '') ? cellName(r, c) : '';
    const got = await ask('Isotope Pattern', [
      { name: 'source', label: 'Compound', value: here, placeholder: 'Formula, such as C10H12N2O' },
      { name: 'ion', label: 'Ion', value: '[M+H]+', suggestions: COMMON_ADDUCTS },
      { name: 'min', label: 'Minimum peak abundance', value: '0.5', type: 'number', unit: '%', help: 'The minimum peak abundance is relative to the tallest peak.' },
      { name: 'found', label: 'Columns for the peaks found, with the error in ppm', value: 'true', type: 'checkbox' },
      { name: 'chart', label: 'Chart', value: 'mirror', options: ISOTOPE_CHARTS },
    ], { ok: 'Insert', note: 'Enter a cell containing a structure, SMILES, or formula, or type a formula or SMILES directly (text that resembles a cell reference, such as C10, is read as a formula unless that cell is non-empty; use $C$10 for the cell). Masses and abundances update automatically (ISOMZ, ISOABUND) when the structure changes; the peak list reflects the current compound. Enter measured peaks in the Found columns.' });
    if (!got) return;
    // (a formula with real subscripts, C₁₀H₁₂N₂O as the messages write it, is the same formula)
    const text = got.source.trim().replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));
    if (!text) { this.host.flash('Enter a compound: a cell such as B2, or a formula such as C₁₀H₁₂N₂O.', 6000); return; }
    // (a cell counts as filled only with a structure or text, or a formula still being worked out:
    // a number or another error is no compound)
    const cellRef = isotopeCell(text, (rr, cc) => holdsCompound(s.value(rr, cc), !!s.cell(rr, cc)?.structure));
    let source: string, compound: string, iso: IsotopeSource | null = null;
    if (cellRef) {
      const ref = `$${cellRef[1].toUpperCase()}$${Number(cellRef[2])}`;
      const rr = Number(cellRef[2]) - 1, cc = colIndex(cellRef[1].toUpperCase());
      let val = s.value(rr, cc);
      // a formula still being worked out (=FORMULA(A1) while the engine answers): wait for its value
      if (isError(val) && val.code === '#BUSY!') {
        await this.chem.settled();
        val = s.value(rr, cc);
        if (isError(val) && val.code === '#BUSY!') { this.book?.recalc(); await this.chem.settled(); val = s.value(rr, cc); }
      }
      source = ref;
      // (a drawn structure's value is its SMILES, which can look like a formula, C1NO1: #373)
      if (typeof val === 'string' && !s.cell(rr, cc)?.structure && readsAsFormula(val, anyElement)) { compound = `=${ref}`; iso = { formula: val }; }
      else {
        compound = `=FORMULA(${ref})`;
        // the structure's formula, to know how many peaks to list
        const cell = s.cell(rr, cc);
        const ask1 = () => (cell?.structure ? this.chem.structure(cell.structure, s.wb.drawingStyle) : typeof val === 'string' && val ? this.chem.smiles(val) : null);
        const m = await this.readByEngine(ask1);
        if (m === undefined) return;
        if (!m || isError(m)) { this.host.flash(`${text} has no structure, SMILES or formula the isotope pattern can read.`, 6000); return; }
        iso = { mol: m };
      }
    } else if (noAtoms(text)) {
      this.host.flash(`"${text}" has no atoms.`, 6000);
      return;
    } else if (readsAsFormula(text, anyElement)) {
      // (any element: TcO2 is a formula, and is then told it has no isotope pattern. Typed here: the
      // table's own Compound cell holds it, and the peaks read that cell, so editing it changes them)
      source = '';
      compound = text;
      iso = { formula: text };
    } else {
      // SMILES typed here (C1NO1), read as ISOMZ("C1NO1") reads it (#373)
      const ask1 = () => this.chem.smiles(text);
      const m = await this.readByEngine(ask1);
      if (m === undefined) return;
      if (!m || isError(m)) {
        this.host.flash(`"${text}" is not a cell, a formula or SMILES. Write a cell such as B2, a formula such as C₁₀H₁₂N₂O (each element once), or SMILES.`, 8000);
        return;
      }
      // the SMILES is the table's own Compound cell, which the peaks read (ring digits are no counts, C1NO1: #373)
      source = '';
      compound = text;
      iso = { mol: m };
    }
    const ion = got.ion.trim() || '[M+H]+';
    const min = Number(got.min);
    const peaks = listedPeaks(iso, ion, Number.isFinite(min) && min >= 0 ? min : 0.5);
    if (isError(peaks)) { this.host.flash(peaks.detail || 'The isotope pattern couldn\'t be calculated.', 8000); return; }
    // to the right of the table the active cell is in, where the cells are empty
    const region = s.currentRegion(r, c);
    const found = got.found === 'true';
    const width = 3 + (found ? 3 : 0) + (found && got.chart === 'mirror' ? 1 : 0), height = 4 + peaks.length;
    let col = region.c2 + 2;
    // (from the first row on with none hidden for the height of the table)
    let top = region.r1;
    for (let rr = top; rr < Math.min(MAX_ROWS, top + height); rr++) if (rowShut(s, rr)) top = rr + 1;
    // (but beside the structure all the same where rows are hidden all over, as by a filter: showing them shows the table)
    const partHidden = top > region.r1 + 100 || top + height > MAX_ROWS;
    if (partHidden) top = region.r1;
    const fits = (c0: number) => fitsOnSheet({ r1: top, c1: c0, r2: top + height - 1, c2: c0 + width - 1 });
    // (nothing held there, nothing worked out there by a property column or an array, and no table, merge, PivotTable or data table)
    const free = (c0: number) => {
      const R = { r1: top, c1: c0, r2: top + height - 1, c2: c0 + width - 1 };
      for (let cc = R.c1; cc <= R.c2; cc++) if (colShut(s, cc)) return false;
      // (nor the cells an array that is blocked now would fill)
      return !inTheWay(s, R) && !calculatedIn(s, R) && ![...s.spillWanted.values()].some((x) => rangesOverlap(x, R)) && !s.keysIn(R).some((k) => cellHoldsContent(s.cells.get(k)));
    };
    while (fits(col) && !free(col)) col++;
    if (!fits(col)) { this.host.flash('The isotope pattern does not fit to the right of these cells: move the structure further up or to the left.', 8000); return; }
    const t = isotopeTable({ sheet: s.name, at: { row: top, col }, source, compound, compoundStyle: source ? undefined : { chem: readsAsFormula(text) }, ion, peaks, found, chart: got.chart as IsotopeChartKind });
    // the sheet it was asked on, even if another is showing now (the chemistry engine may have
    // taken a while): the free cells were found there
    const shown = v.sheet === s;
    // (clear of the charts on that sheet, placed by its own row heights and the column widths the
    // table is about to set, as the chart will stand once it is in)
    const chart = t.chart ? v.clearOfCharts(t.chart, s, t.widths) : null;
    const range = { r1: top, c1: col, r2: top + t.rows - 1, c2: col + t.cols - 1 };
    if (!fitsOnSheet(range)) { this.host.flash('The isotope pattern does not fit on the sheet.', 8000); return; }
    const fill = (sh: Sheet) => {
      for (const x of t.cells) {
        if (x.input) sh.setInput(x.row, x.col, x.input);
        if (x.style) sh.patchStyle({ r1: x.row, c1: x.col, r2: x.row, c2: x.col }, x.style);
      }
      for (const [cc, w] of t.widths) sh.setColWidth(cc, w);
      if (chart) sh.setCharts([...sh.charts, chart]);
    };
    if (!(shown ? this.edit('Insert Isotope Pattern', fill, () => range) : this.editSheet(s, 'Insert Isotope Pattern', fill, range))) return;
    if (chart && shown) v.pickChart(chart.id);
    this.host.flash((partHidden ? 'Some rows of the table are hidden. ' : '') + (found ? 'Enter your measured m/z and intensity values in the Found columns; the chart and ppm errors update automatically. The listed peaks remain fixed if the structure changes.' : 'You can edit the ion in its cell; the masses and abundances update automatically. The listed peaks remain fixed if the structure changes.'), 8000);
  }

  /** Chemistry > Insert Property Column…: pick properties to work out from a column of structures. */
  private async propertyColumns(choice?: PropertyAnswer): Promise<void> {
    const v = this.view;
    const s = v.sheet!;
    // (typing still open goes in first: the columns offered are read from the cells as they will be)
    if (!this.finishTyping()) return;
    const { r, c } = v.sel.active;
    const region = s.currentRegion(r, c);
    if (!choice) {
      const cols = structureColumns(s, region);
      if (!cols.length) {
        this.host.flash(SHEET_REASONS['property-column'], 8000);
        return;
      }
      const got = await askProperties({ columns: cols, col: cols.some((x) => x.col === c) ? c : cols[0].col, hammett: this.hammettSetup(s, region) });
      if (!got) return;
      choice = got;
    }
    this.insertPropertyColumns(s, choice.col, choice.props, region, choice.hammett);
  }

  /** The Hammett section of Insert Property Columns: the reference positions a column's structures offer, and a picture of one marked up. */
  private hammettSetup(s: Sheet, region: Range): HammettSetup {
    const structures = (col: number): Structure[] => {
      const out: Structure[] = [];
      for (let r = region.r1; r <= Math.min(region.r2, region.r1 + 500); r++) { const st = s.cell(r, col)?.structure; if (st) out.push(st); }
      return out;
    };
    const ORDER = ['wavy', 'star', 'bead', 'numbered'];
    const rank = (ref: string) => (ORDER.includes(ref) ? ORDER.indexOf(ref) : 3 + Number(ref) / 100);
    return {
      refs: (col) => {
        const used = new Map<string, number>();
        for (const st of structures(col)) for (const ref of attachRefs(this.pictures.doc(st)).keys()) used.set(ref, (used.get(ref) ?? 0) + 1);
        return [...used].sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0])).map(([value]) => ({ value, label: refLabel(value) }));
      },
      look: (col, ref, w, h) => {
        const sts = structures(col);
        if (!sts.length) return { picture: null, note: 'In SMILES, write the reference position as * on a ring carbon, e.g. *c1ccc(OC)cc1.' };
        let once = 0, several = 0;
        let onRing = null as Structure | null;
        for (const st of sts) {
          const d = this.pictures.doc(st), n = refAtoms(d, ref).length;
          if (n === 1) once++;
          if (n > 1) several++;
          if (!onRing && n && refMarks(d, ref)) onRing = st;
        }
        const n = sts.length, none = n - once - several, name = refLabel(ref).replace(/^\S+ /, '').toLowerCase();
        let note = once === n ? (n === 1 ? 'Found in the structure.' : `Found once in each of the ${n} structures.`)
          : once || several ? `Found once in ${once} of the ${n} structures${none ? `; ${none} ${none === 1 ? 'has' : 'have'} none and will show #N/A` : ''}${several ? `; ${several} ${several === 1 ? 'has' : 'have'} more than one and will show #N/A` : ''}.`
          : `None of the structures has a ${name} attachment point yet: right-click a ring carbon and choose Attachment Point.`;
        if (once + several && !onRing) note += ' It must be attached directly to a benzene ring carbon.';
        const fit = onRing && this.pictures.fitted(onRing, w, h);
        const m = fit && refMarks(fit.doc, ref);
        if (!fit || !m) return { picture: null, note };
        const c = fit.at(m.centre);
        // (inside the ring, clear of the groups on it)
        const marks = m.places.map(({ atom, place }) => {
          const p = fit.at(atom);
          return { x: c.x + (p.x - c.x) * 0.5, y: c.y + (p.y - c.y) * 0.5, text: place };
        });
        return { picture: { canvas: fit.canvas, w: fit.w, h: fit.h, ref: fit.at(m.ref), marks }, note };
      },
    };
  }

  private insertPropertyColumns(s: Sheet, col: number, props: PropertyChoice[], region: Range, hammett?: HammettChoice): void {
    // the first row of data: the first structure (or SMILES) in the column; the row above it is the header
    let first = -1;
    for (let r = region.r1; r <= region.r2; r++) {
      const v = s.values.get(keyOf(r, col));
      if (s.cell(r, col)?.structure || (typeof v === 'string' && r > region.r1)) { first = r; break; }
      // (without a header, the first row's SMILES is the first compound)
      // (NO over more SMILES is hydroxylamine: a heading for numbers, No., would stand over numbers)
      const under = r === region.r1 ? s.values.get(keyOf(r + 1, col)) : undefined;
      if (typeof v === 'string' && v && r === region.r1 && !this.hasHeader(s, region) && (region.r2 === region.r1 || writtenAsSmiles(v, v.trim() === 'NO' && typeof under === 'string' && writtenAsSmiles(under)))) { first = r; break; }
    }
    if (first < 0) first = region.r1 + (this.hasHeader(s, region) ? 1 : 0);
    // (no title over the cells above when the compounds start where the block does)
    let header = first > region.r1 ? first - 1 : -1;
    // compounds with no structure yet above the first one: the headings go in the header row over
    // them (the table's, else the column's own heading), and those rows calculate too
    const table = s.tableAt(first, col);
    let top = first;
    while (top - 1 > region.r1 && !this.cellText(s, top - 1, col)) top--;
    if (table?.header && first > table.range.r1 + 1) top = table.range.r1 + 1;
    if (top < first && typeof s.values.get(keyOf(top - 1, col)) === 'string') { first = top; header = top - 1; }
    const at = region.c2 + 1;
    // (a title merged over the block and the next column is no heading of the new one; a table's own must be unmerged first)
    if (header >= 0 && !table && mergedAcross(s, at, header, header)) header = -1;
    if (this.refusesColumnInMerge(s, header >= 0 ? header : first, region.r2, at)) return;
    const ref = cellName(first, col);
    const headStyle = header >= 0 ? s.styleAt(header, col) : undefined;
    const hm = hammett?.columns ?? [];
    const count = props.length + hm.length;
    if (!count) return;
    if (at + count > MAX_COLS || s.insertLosesData('col', at, count)) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
    if (!this.edit(count > 1 ? 'Insert Property Columns' : 'Insert Property Column', (sh) => {
      sh.insertCols(at, count);
      props.forEach((p, i) => {
        const def = PROPERTIES[p.name];
        const target = at + i;
        const extra = p.name === 'HRMS' && p.adduct && p.adduct !== '[M+H]+' ? `,"${p.adduct.replace(/"/g, '""')}"`
          : p.name === 'DUPLICATE' ? `,$${colName(col)}:$${colName(col)}` : '';
        const style: CellStyle = {};
        if (def.format !== 'General') style.numFmt = def.format;
        if (def.chem) style.chem = true;
        sh.setColDef(target, { formula: `=${p.name}(${ref}${extra})`, firstRow: first, style: Object.keys(style).length ? style : undefined });
        if (header >= 0 && !sh.cell(header, target)?.input) {
          sh.setInput(header, target, p.name === 'HRMS' ? `${p.adduct ?? '[M+H]+'} m/z` : def.label);
          if (headStyle) sh.patchStyle({ r1: header, c1: target, r2: header, c2: target }, { bold: headStyle.bold, fill: headStyle.fill, align: headStyle.align, borders: headStyle.borders });
        }
        sh.setColWidth(target, p.name === 'SMILES' ? 220 : p.name === 'INCHIKEY' ? 200 : p.name === 'FORMULA' || p.name === 'DUPLICATE' ? 96 : 80);
      });
      // Hammett constants, counted from the reference position picked
      hm.forEach((what, i) => {
        const target = at + props.length + i;
        const extra = hammett!.orthoSp && what !== 'group' ? ',"ortho=sp"' : '';
        sh.setColDef(target, { formula: `=HAMMETT(${ref},"${what}","${hammett!.ref.replace(/"/g, '""')}"${extra})`, firstRow: first, style: what === 'group' ? { chem: true } : { numFmt: '0.00' } });
        if (header >= 0 && !sh.cell(header, target)?.input) {
          sh.setInput(header, target, HAMMETT_HEADS[what]);
          const italic = what === 'F' || what === 'R' ? true : headStyle?.italic;
          if (headStyle || italic) sh.patchStyle({ r1: header, c1: target, r2: header, c2: target }, { bold: headStyle?.bold, fill: headStyle?.fill, align: headStyle?.align, borders: headStyle?.borders, italic });
        }
        sh.setColWidth(target, what === 'group' ? 96 : 64);
      });
    })) return;
    const names = [...props.map((p) => PROPERTIES[p.name].label), ...hm.map((w) => HAMMETT_HEADS[w])];
    this.host.flash(`Added ${names.join(', ')}. Type over any value to replace it; Reset to Calculated restores it.`, 6000);
  }

  /**
   * A new sheet laid out as a reagent table: each reagent's structure gives its MW, and its
   * equivalents give its amount from the limiting reagent's (row 2), as mass and, with a density
   * or concentration, volume. Every worked-out value can be typed over.
   */
  private reagentTable(): void {
    const wb = this.book;
    const v = this.view;
    if (!wb || !this.finishTyping()) return;
    const names = new Set(wb.sheets.map((x) => x.name.toLowerCase()));
    let name = 'Reagents';
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `Reagents ${i}`;
    const s = wb.edit('Reagent Table', () => {
      const sh = wb.addSheet(name, wb.active + 1);
      fillReagentTable(sh, unitPrefs.place);
      return sh;
    }, v.place());
    v.goSheet(wb.sheets.indexOf(s));
    this.host.flash('Reagent table: enter the limiting reagent\'s mmol in E2, then each reagent\'s structure (draw or type SMILES) and equivalents. MW, mmol, mass and volume are calculated; type over any to override.', 10000);
  }

  /** Is the active cell shown as chemistry (by its look, or because its text has a formula)? */
  private chemShown(): boolean {
    const s = this.view.sheet;
    if (!s) return false;
    const { r, c } = this.view.sel.active;
    const v = s.values.get(keyOf(r, c));
    return showsChem(s.styleAt(r, c)?.chem, v, s.wb.autoChem, typeof v === 'string' ? runsOf(s.cell(r, c)) : undefined);
  }

  /** Put back the calculated values where they were typed over. */
  private resetCalculated(): void {
    const v = this.view;
    const s = v.sheet!;
    const keys = this.keysSelected(s).filter((k) => s.isOverride(rowOf(k), colOf(k)));
    if (!keys.length) { this.host.flash('None of the selected cells has a value typed over a calculated one.'); return; }
    if (!this.edit('Reset to Calculated', (sh) => {
      for (const k of keys) sh.setCell(rowOf(k), colOf(k), { style: sh.cell(rowOf(k), colOf(k))?.style });
    })) return;
    this.host.flash(`Reset ${keys.length} cell${keys.length > 1 ? 's' : ''} to the calculated value.`);
  }

  // ---------------------------------------------------------------- clipboard

  /** How many copies were asked for (one that waits for results gives way to a later one). */
  private copyAsked = 0;
  /** A copy waiting for results, over once its cells are on the clipboard (true) or it gave up (false; 'replaced' when another copy took its place): a paste waiting for it has nothing to paste then. */
  private copying: Promise<boolean | 'replaced'> | null = null;
  /** Ends the wait of a paste for that copy. */
  private copyOver: (ok: boolean | 'replaced') => void = () => {};
  /** How often Escape was pressed: it ends every copy that waits, one that another took the place of too. */
  private copyEscapes = 0;

  /** Copy (or cut) the selected cells. A single structure goes as a drawing, for ChemDraw and Word. */
  async copy(cut = false): Promise<void> {
    const v = this.view;
    const s = v.sheet;
    const wb = this.book;
    if (!s || !wb || !this.finishTyping()) return;
    const asked = ++this.copyAsked;
    // (one that still waits gives way to this one: a paste asked for from here on is of these cells)
    this.copying = null;
    // every block selected: they copy together when they share their rows (side by side) or their columns (one above the other), as in Excel
    const areas = v.areas().map((a) => growToMerges(s, a));
    const side = areas.every((a) => a.r1 === areas[0].r1 && a.r2 === areas[0].r2);
    const stack = areas.every((a) => a.c1 === areas[0].c1 && a.c2 === areas[0].c2);
    if (areas.length > 1 && (!side && !stack || cut)) { this.host.flash(cut && (side || stack) ? 'Cut cannot be used on multiple selected ranges at once.' : 'This command cannot be used on multiple ranges that do not align.'); return; }
    const sel = { r1: areas[0].r1, c1: areas[0].c1, r2: areas[0].r2, c2: areas[0].c2 };
    for (let i = 1; i < areas.length; i++) {
      const a = areas[i];
      if (a.r1 < sel.r1) sel.r1 = a.r1;
      if (a.c1 < sel.c1) sel.c1 = a.c1;
      if (a.r2 > sel.r2) sel.r2 = a.r2;
      if (a.c2 > sel.c2) sel.c2 = a.c2;
    }
    // (one block is copied as selected, blank cells included, as Excel copies it, with whole columns,
    // rows and huge selections only as far as the cells in use; of several, only a whole column or
    // row stops there, so an empty area is still an area)
    const C = copyRange(s, sel);
    const R = areas.length > 1
      ? { ...sel, r2: sel.r2 >= MAX_ROWS - 1 ? Math.min(sel.r2, Math.max(s.lastRow, s.lastDataRow, sel.r1)) : sel.r2, c2: sel.c2 >= MAX_COLS - 1 ? Math.min(sel.c2, Math.max(s.lastCol, sel.c1)) : sel.c2 }
      : C.r1 <= C.r2 && C.c1 <= C.c2 ? C : { r1: sel.r1, c1: sel.c1, r2: sel.r1, c2: sel.c1 };
    if (!cut && areas.length === 1 && R.r1 === R.r2 && R.c1 === R.c2 && s.cell(R.r1, R.c1)?.structure) {
      const st = s.cell(R.r1, R.c1)!.structure!;
      try {
        this.host.flash(await this.host.copyStructure(st.contents, wb.drawingStyle));
      } catch (e) {
        this.host.flash('Could not copy: ' + String(e));
      }
      this.clip = null;
      v.copied = { sheet: s, range: R };
      v.refresh();
      return;
    }
    if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) > MAX_BLOCK_CELLS) { this.host.flash('That is too many cells to copy at once.'); return; }
    // the rows and columns copied: those in a block selected and shown (hidden rows and columns, such as the rows a filter hides,
    // are left out of the text and the HTML table, and of the cells pasted back here)
    const picked = (intervals: [number, number][], lo: number, hi: number, hidden: { has(k: number): boolean }): number[] => {
      intervals.sort((a, b) => a[0] - b[0]);
      const out: number[] = [];
      let cur = lo;
      for (const [a, b] of intervals) {
        if (b < cur) continue;
        const start = Math.max(cur, a);
        const end = Math.min(hi, b);
        for (let i = start; i <= end; i++) if (!hidden.has(i)) out.push(i);
        cur = end + 1;
        if (cur > hi) break;
      }
      return out;
    };
    const rowList = picked(areas.map((a) => [a.r1, a.r2]), R.r1, R.r2, s.hiddenRows);
    const colList = picked(areas.map((a) => [a.c1, a.c2]), R.c1, R.c2, s.hiddenCols);
    if (!rowList.length || !colList.length) { this.host.flash('Every row or column selected is hidden, so there is nothing to copy.'); return; }
    // (results still being worked out are waited for: other programs would get an empty cell for a structure, or #BUSY!)
    const pending = () => { for (const r of rowList) for (const c of colList) if (isBusy(s.values.get(keyOf(r, c)))) return true; return false; };
    if (pending()) {
      this.host.flash('Calculating the selected cells before they are copied…', 30000);
      const turn = copyTurnNow();
      const wait = this.settledValues(s, pending);
      // (a paste asked for meanwhile is of these cells: it waits until they are on the clipboard)
      const escapes = this.copyEscapes;
      let done = (_ok: boolean | 'replaced'): void => {}, ok: boolean | 'replaced' = false;
      const copying = this.copying = new Promise<boolean | 'replaced'>((over) => { done = this.copyOver = over; });
      try {
        const got = await wait;
        // (another copy asked for meanwhile, here or elsewhere in Chemweave, is the one wanted)
        if (asked !== this.copyAsked || turn !== copyTurnNow()) { ok = escapes === this.copyEscapes ? 'replaced' : false; return; }
        if (!this.host.isOpen(wb)) return;
        if (got === 'changed') { this.host.flash('The workbook changed while the selected cells were being calculated, so they were not copied. Copy them again.', 8000); return; }
        if (got === 'busy') { this.host.flash('The selected cells are still being calculated, so they were not copied. Copy them again in a moment.', 8000); return; }
        ok = await this.copyBlock(cut, s, R, sel, rowList, colList);
      } finally { done(ok); if (this.copying === copying) this.copying = null; }
      return;
    }
    await this.copyBlock(cut, s, R, sel, rowList, colList);
  }

  /** The cells of these rows and columns of a block go on the clipboard (their values are all in). Whether they did. */
  private async copyBlock(cut: boolean, s: Sheet, R: Range, sel: Range, rowList: number[], colList: number[]): Promise<boolean> {
    const v = this.view;
    for (const r of rowList) for (const c of colList) {
      const failure = s.chemistryFailureAt(keyOf(r, c));
      if (!failure) continue;
      this.host.flash(`${failure.detail} The selected cells could not be copied.`, 10000);
      return false;
    }
    const whole = rowList.length === R.r2 - R.r1 + 1 && colList.length === R.c2 - R.c1 + 1;
    // (a cut moves every cell of its range, so its cells are all kept)
    const block = whole || cut ? s.copy(R) : pickBlock(s.copy(R), R, rowList, colList);
    keepExtras(block, s, R, sel);
    const rows: string[][] = rowList.map((r) => colList.map((c) => this.cellText(s, r, c)));
    const text = toDelimited(rows, '\t').replace(/\r\n$/, '') + '\r\n';
    const own = ownClipText(block, s.wb);
    const id = `${Date.now().toString(36)}${(++copyCount).toString(36)}`;
    this.clip = { text, own, id, block, sheet: s, range: R, cut, cells: cut ? cellsIn(s, R) : new Map(), edits: s.wb.edits, sort: s.lastSort };
    this.endedCut = null;
    v.copied = { sheet: s, range: R };
    v.refresh();
    // (the table carries the copy's mark: what is on the clipboard later is this copy when the mark is the same)
    const html = this.htmlTable(s, R, false, whole ? undefined : { rows: rowList, cols: colList }).replace('<table ', `<table ${COPY_MARK}="${id}" `);
    // (the structures, for a paste into a document or on a slide here: other programs get their SMILES)
    const drawings: CopiedCells['drawings'] = new Map();
    rowList.forEach((r, i) => colList.forEach((c, j) => {
      const st = s.cell(r, c)?.structure;
      if (st) drawings.set(`${i},${j}`, { contents: st.contents, style: s.wb.drawingStyle, text: rows[i][j] });
    }));
    rememberCopiedCells({ id, text, html, drawings });
    try {
      const took = await this.host.writeCells(own, text, html);
      const n = rowList.length * colList.length;
      // only the text went on the clipboard, which can't be told from the same text copied elsewhere: a paste
      // would never move the cells, so this is a copy
      // (a copy the browser could put there as text alone is known by its text, since no table of ours is there to carry the mark)
      if (took === 'text') { if (this.clip?.id === id) this.clip = { ...this.clip, textOnly: true }; copiedCellsWereText(id); }
      if (cut && took === 'text') {
        if (this.clip?.id === id) this.clip = { ...this.clip, cut: false, ...(whole ? {} : { block: keepExtras(pickBlock(s.copy(R), R, rowList, colList), s, R, sel) }) };
        this.host.flash('The browser put only text on the clipboard, so the cells were copied, not cut: paste them, then delete the originals.', 8000);
        return true;
      }
      this.host.flash(`${cut ? 'Cut' : 'Copied'} ${n === 1 ? cellName(rowList[0], colList[0]) : `${rowList.length} × ${colList.length} cells`}${cut ? ': paste to move them' : ''}. Excel gets the values, and SMILES for structures.`);
      return true;
    } catch (e) {
      this.host.flash('Could not use the clipboard: ' + String(e));
      return false;
    }
  }

  /** A cell as text for other programs: what it shows (structures as SMILES). */
  private cellText(s: Sheet, r: number, c: number): string {
    const v = s.values.get(keyOf(r, c));
    if (s.cell(r, c)?.structure) return typeof v === 'string' ? v : '';
    if (v === undefined || v === null) return '';
    if (isError(v)) return (v as CellError).code;
    return s.shownText(r, c);
  }

  /** The cells as an HTML table, so Word and Excel keep bold, colours and alignment. */
  private htmlTable(s: Sheet, R: Range, pictures = false, only?: { rows: number[]; cols: number[] }): string {
    const lines: string[] = ['<table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse">'];
    const rowsIn = only && new Set(only.rows), colsIn = only && new Set(only.cols);
    const rows: number[] = [], cols: number[] = [];
    for (let r = R.r1; r <= R.r2; r++) if (!s.hiddenRows.has(r) && (!rowsIn || rowsIn.has(r))) rows.push(r);
    for (let c = R.c1; c <= R.c2; c++) if (!s.hiddenCols.has(c) && (!colsIn || colsIn.has(c))) cols.push(c);
    // a merged block as it is in this table: over the rows and columns of it that are here, from the first of them
    const spans = new Map<Range, { r: number; c: number; html: string }>();
    const spanOf = (m: Range) => {
      let at = spans.get(m);
      if (!at) {
        // (found by halving: the rows and columns are in order, and there may be thousands of merged blocks)
        const r = firstFrom(rows, m.r1), c = firstFrom(cols, m.c1), high = firstFrom(rows, m.r2 + 1) - r, wide = firstFrom(cols, m.c2 + 1) - c;
        spans.set(m, at = { r: rows[r], c: cols[c], html: `${wide > 1 ? ` colspan="${wide}"` : ''}${high > 1 ? ` rowspan="${high}"` : ''}` });
      }
      return at;
    };
    for (const r of rows) {
      const tds: string[] = [];
      for (const c of cols) {
        const m = s.mergeAt(r, c), at = m && spanOf(m);
        if (at && (at.r !== r || at.c !== c)) continue;
        const span = at ? at.html : '';
        // (what a merged block shows is its top-left cell's, even with that cell's row or column hidden)
        const cell = this.cellHtml(s, m ? m.r1 : r, m ? m.c1 : c, pictures);
        tds.push(`<td${span}${cell.attrs}>${cell.body}</td>`);
      }
      lines.push(`<tr>${tds.join('')}</tr>`);
    }
    lines.push('</table>');
    return lines.join('');
  }

  /** One cell for an HTML table: its look as the <td>'s attributes, and what it shows (a structure as a picture, for printing). */
  private cellHtml(s: Sheet, r: number, c: number, pictures: boolean, fit?: { w: number; h: number; /** The width of a merged block's part on the page printed. */ part?: number; limits?: SparkLimitsKept; /** Structures as lines and shapes, not pictures. */ lines?: boolean }): { attrs: string; body: string; look?: string; indent?: number; paint?: string } {
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const picture = (): string | null => {
      const st = pictures ? s.cell(r, c)?.structure : undefined;
      if (!st) return null;
      const b = this.pictures.box(st), svg = fit?.lines ? this.pictures.printSvg(st) : null, bmp = svg ? null : this.pictures.bitmap(st, 4, true);
      const url = bmp && canvasPngUrl(bmp);
      if (!svg && !url) return null;
      // printed pages: shrunk to fit the cell, as the grid shows it (points to pixels: 4/3)
      const k = fit ? Math.min(1, (fit.w - 4) / (b.w * 4 / 3), (fit.h - 4) / (b.h * 4 / 3)) : 1;
      const size = `style="width:${b.w * k}pt;height:${b.h * k}pt"`;
      // (its labels are the structure's own, whatever the cell's font is)
      return svg ? svg.replace('<svg ', () => `<svg ${size.slice(0, -1)};font-weight:400;font-style:normal;direction:ltr" `) : `<img src="${url}" ${size} alt="">`;
    };
    // what the cell shows (its table's look and its conditional formatting too), not only what it was given
    const st = s.shownStyleAt(r, c);
    const look = s.condLook(r, c);
    const v = s.values.get(keyOf(r, c));
    const num = typeof v === 'number';
    // Excel reads a number with x:num and keeps its full value
    // (printed, a number too wide for its cell is rounded or #### as in the grid, never cut off mid-digit)
    const full = fit && look?.hideValue ? '' : this.cellText(s, r, c);
    // (the room inside the borders: where two cells meet, each has half of the wider line)
    const edge = fit && (num || st?.rotate) ? this.printedEdges(s, r, c) : { x: 0, y: 0 };
    const inW = fit ? Math.min(fit.w, fit.part ?? fit.w) - edge.x : 0, inH = fit ? fit.h - edge.y : 0;
    // (printed with no Wrap Text, a text's lines are one, as in the grid)
    const breaks = fit && !num && !st?.wrap ? turnedLine : oneBreaks;
    const text = breaks(fit && num && full && full !== TOO_LARGE.text ? this.view.numberShown(v, full, st, inW, inH) : full);
    // typed text: formatting on part of it, and formulas with their numbers lowered and charges
    // raised, as the grid shows them (for copying and printing alike)
    const typed = typeof v === 'string' && !s.cell(r, c)?.structure;
    // (a line break from Windows can have its two characters in two runs)
    const runs = (typed ? runsOf(s.cell(r, c)) : undefined)?.map((x, i, all) => ({ ...x, text: breaks(x.text.endsWith('\r') && all[i + 1]?.text.startsWith('\n') ? x.text.slice(0, -1) : x.text) }));
    const rich = typed ? cellTextHtml(text, st, runs && runs.map((x) => x.text).join('') === text ? runs : undefined, showsChem(st?.chem, v, s.wb.autoChem, runs)) : null;
    const css: string[] = [];
    if (st?.bold) css.push('font-weight:700');
    if (st?.italic) css.push('font-style:italic');
    // (a line on the cell would run under every piece of rich text: its pieces carry their own)
    // (Strikethrough from the ribbon is the cell's strike, a file's own is excel.strike)
    const lines = rich === null ? [...(st?.underline ? ['underline'] : []), ...(st?.strike || st?.excel?.strike ? ['line-through'] : [])] : [];
    if (lines.length) css.push(`text-decoration:${lines.join(' ')}`);
    // a whole cell lowered or raised (Subscript, Superscript), where there is no rich text to carry it
    const lowered = st?.pos ?? (st?.excel?.vertAlign === 'superscript' ? 'sup' : st?.excel?.vertAlign === 'subscript' ? 'sub' : undefined);
    if (rich === null && lowered) css.push(`vertical-align:${lowered === 'sup' ? 'super' : 'sub'}`);
    // a double or accounting underline: as CSS draws one, and as Excel's own HTML names it
    const uKind = st?.underline ? st.excel?.u : undefined;
    if (rich === null && uKind) css.push(`text-decoration-style:${/^double/.test(uKind) ? 'double' : 'solid'};text-underline-style:${uKind === 'singleAccounting' ? 'single-accounting' : uKind === 'doubleAccounting' ? 'double-accounting' : 'double'}`);
    // (a file's colors, alignment and fonts are checked or quoted, so none can end the style or add a rule)
    // (a color its number format asks for, [Red], comes first, as in the grid: a format may tell a loss from a gain by it alone)
    const color = safeColor(formatValue(v ?? null, st?.numFmt).color) ?? safeColor(st?.color), fill = safeColor(st?.fill);
    if (color) css.push(`color:${color}`);
    if (fill) css.push(`background:${fill}`);
    // a data bar, an icon or a sparkline, as a picture behind the text (printing: the grid draws them itself)
    const marks = fit ? cellMarks(s, r, c, fit.w, fit.h, fit.limits) : '';
    if (marks) css.push(`background-image:url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${n2(fit!.w)}" height="${n2(fit!.h)}">${marks}</svg>`)}")`, 'background-repeat:no-repeat', 'background-position:0 0');
    if (st?.align && /^(left|center|right|justify)$/.test(st.align)) css.push(`text-align:${st.align}`);
    const edges = shownBorders(s, r, c);
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const b = edges?.[side];
      if (b) css.push(`border-${side}:${b.style === 'thick' ? '2.25pt' : b.style === 'medium' ? '1.5pt' : '.5pt'} ${b.style === 'double' ? 'double' : b.style === 'dashed' ? 'dashed' : b.style === 'dotted' ? 'dotted' : 'solid'} ${safeColor(b.color) ?? '#000'}`);
    }
    // numbers sit on the right unless set otherwise, as on screen
    if (num && !st?.align) css.push(`text-align:${formatValue(v, st?.numFmt).align}`);
    if (fit) {
      if (st?.valign === 'top' || st?.valign === 'middle') css.push(`vertical-align:${st.valign}`);
      // (a number's lines are given: broken anywhere else it would read as two)
      if (st?.wrap && !num && !st.rotate) css.push('white-space:pre-wrap;overflow-wrap:break-word'); else css.push('white-space:pre;overflow:hidden');
      if (st?.size) css.push(`font-size:${Number(st.size)}pt`);
      // (a cell with no font of its own is in the theme's body font, as in the grid)
      const family = st?.font ?? (s.wb.theme ? themeOf(s.wb.theme).minor : undefined);
      if (family) css.push(`font-family:${cssFamily(family)}, Calibri, Carlito, Arial, sans-serif`);
    } else {
      // copied: the font and size the grid shows (cells with none of their own are in the theme's body font)
      css.push(`font-size:${Number(st?.size ?? CELL_SIZE)}pt`);
      const family = st?.font ?? (s.wb.theme ? themeOf(s.wb.theme).minor : undefined);
      if (family) css.push(`font-family:${cssFamily(family)}`);
    }
    const quoted = (list: string[]) => esc(list.join(';')).replace(/"/g, '&quot;');
    const drawn = picture();
    let shown = rich ?? esc(text).replace(/\n/g, '<br>');
    // (moved in from the side it is set to, as in the grid; wrapped text keeps that room on both sides, so its lines break where the grid's do)
    const side = st?.align ?? formatValue(v ?? null, st?.numFmt).align;
    const pad = fit && st?.indent && !st.rotate && side !== 'center' && drawn === null && text ? Math.min(textPad(st, side), Math.floor(fit.w / (st.wrap && !num ? 2 : 1))) : 0;
    // (copied: as Excel's own HTML says it, in characters and as room)
    if (!fit && st?.indent && st.indent > 0 && st.indent <= 250 && !st.rotate && side !== 'center') css.push(`padding-${side === 'right' ? 'right' : 'left'}:${textPad(st, side) - 3}px`, `mso-char-indent-count:${Math.round(st.indent)}`);
    if (pad) css.push(st?.wrap && !num ? `padding:0 ${pad}px` : `padding-${side === 'right' ? 'right' : 'left'}:${pad}px`);
    if (fit && st?.rotate && drawn === null && text) {
      // turned text, where the grid has it: its middle placed in the cell, then turned about it
      const line = turnedLine(text), stacked = st.rotate === 255;
      const at = this.view.turnedAt(line, st, st.align ?? formatValue(v ?? null, st.numFmt).align, inW, inH);
      css.push('position:relative');
      const own = [`position:absolute;left:${n2(at.x)}px;top:${n2(at.y)}px;transform:translate(-50%,-50%)${stacked ? '' : ` rotate(${-st.rotate}deg)`}`, `white-space:pre;text-align:center;line-height:${n2(at.line)}px`, ...(st.underline || st.strike || st.excel?.strike ? [`text-decoration:${[...(st.underline ? ['underline'] : []), ...(st.strike || st.excel?.strike ? ['line-through'] : [])].join(' ')}`] : [])];
      shown = `<span class="sp-turned" style="${own.join(';')}">${stacked ? [...line].map(esc).join('<br>') : esc(line)}</span>`;
    }
    // (printing: the text's own look, without the cell's fill, marks and borders, for the part of it over another cell)
    const own = fit ? { look: quoted(css.filter((x) => !/^(?:background|border|padding)/.test(x))), ...(pad ? { indent: Math.max(0, pad - 3) } : {}), paint: quoted(css.filter((x) => /^(?:background(?:-[a-z]+)?:|border-)/.test(x))) } : {};
    return { ...own, attrs: `${num ? ` x:num="${v}"` : ''}${css.length ? ` style="${quoted(css)}"` : ''}`, body: drawn ?? shown };
  }

  /** How many pixels of a printed cell (a merged block) its borders take across and down: half of each line, the wider of its own and the cell's beside it. */
  private printedEdges(s: Sheet, r: number, c: number): { x: number; y: number } {
    const m = s.mergeAt(r, c) ?? { r1: r, c1: c, r2: r, c2: c }, grid = s.pageSetup?.gridlines ? 1 : 0;
    const wide = (rr: number, cc: number, side: 'top' | 'right' | 'bottom' | 'left') => {
      if (rr < 0 || cc < 0) return 0;
      const b = (s.mergeAt(rr, cc) ?? null), style = shownBorders(s, b ? b.r1 : rr, b ? b.c1 : cc)?.[side]?.style;
      return style === 'thick' ? 3 : style === 'medium' ? 2 : style ? 1 : 0;
    };
    // (the next cell that shows, past hidden columns and rows)
    const next = (from: number, step: 1 | -1, size: (i: number) => number) => { let i = from + step; for (let n = 0; n < 1000 && i >= 0 && size(i) <= 0; n++) i += step; return i; };
    const col = (i: number) => this.view.colWidth(i), row = (i: number) => this.view.rowHeight(i);
    const x = Math.max(grid, wide(r, c, 'left'), wide(r, next(m.c1, -1, col), 'right')) + Math.max(grid, wide(r, c, 'right'), wide(r, next(m.c2, 1, col), 'left'));
    const y = Math.max(grid, wide(r, c, 'top'), wide(next(m.r1, -1, row), c, 'bottom')) + Math.max(grid, wide(r, c, 'bottom'), wide(next(m.r2, 1, row), c, 'top'));
    return { x: x / 2, y: y / 2 };
  }

  /** File > Print and Print Preview: the sheet's pages, as its page setup lays them out. */
  /** (`sheet`, by its place in the workbook: that one in place of the one showing, for the whole workbook) */
  printedSheet(opts: { sheet?: number; selection: boolean; ignoreArea: boolean; file: string; cut?: CutObjects; numbers?: { from: number; total: number }; /** Structures in cells as lines and shapes, not pictures. */ lines?: boolean }): PrintedSheet | null {
    if (opts.sheet !== undefined) { this.view.commitEdit(); return this.view.asSheet(opts.sheet, () => this.printedSheet({ ...opts, sheet: undefined })); }
    const v = this.view, s = v.sheet, wb = this.book;
    if (!s || !wb) return null;
    v.commitEdit();
    const sel = opts.selection ? chosenCells(s, growToMerges(s, v.sel.range), (r, c) => v.runningWidth(r, c)) : null;
    if (opts.selection && !sel) return null;
    return printSheet(wb, s, this.printDeps(opts.lines), { selection: sel ?? undefined, ignoreArea: opts.ignoreArea, file: opts.file, ...(opts.numbers ? { numbers: opts.numbers } : {}), ...(opts.cut ? { cut: opts.cut } : {}) });
  }

  /** How many pages a sheet of the workbook prints on (Print Entire Workbook's page numbers). */
  printedCount(i: number): number {
    this.view.commitEdit();
    const s = this.book?.sheets[i];
    return s ? this.view.asSheet(i, () => pagesPrinted(s, this.printDeps(), { file: '' })) : 0;
  }

  /** The cells printed as the grid shows them. */
  private printDeps(lines = false): SheetPrintDeps {
    // (the sizes of the sheet showing now: its pages are made later, when another may be)
    const at = this.view.sizesNow(), wb = this.book, sheet = this.view.sheet;
    const limits: SparkLimitsKept = new Map();
    return {
      rowHeight: at.row,
      textWidth: (r, c) => this.view.asSheet(sheet ? wb!.sheets.indexOf(sheet) : -1, () => this.view.runningWidth(r, c)),
      cellHtml: (sh, r, c, part) => {
        const m = sh.mergeAt(r, c);
        const w = m ? Array.from({ length: m.c2 - m.c1 + 1 }, (_, i) => at.col(m.c1 + i)).reduce((a, b) => a + b, 0) : at.col(c);
        const h = m ? Array.from({ length: m.r2 - m.r1 + 1 }, (_, i) => at.row(m.r1 + i)).reduce((a, b) => a + b, 0) : at.row(r);
        return this.cellHtml(sh, r, c, true, { w, h, limits, lines, ...(part === undefined ? {} : { part }) });
      },
    };
  }

  /**
   * The objects on the pages File ▸ Print will print (`selection`, `ignoreArea` as printedSheet has
   * them), with their cropped pictures cut down to the part shown (sheet-print.ts cropSheetPictures),
   * and the sheet they are of: printedSheet prints them only with that sheet.
   */
  async printedObjects(opts: { sheet?: number; selection: boolean; ignoreArea: boolean }, pixels: ReadPixels, progress?: (done: number, total: number) => void): Promise<CutObjects> {
    const v = this.view, s = opts.sheet === undefined ? v.sheet : this.book?.sheets[opts.sheet];
    if (!s) return { sheet: null, objects: [], missed: 0 };
    v.commitEdit();
    const sel = opts.selection ? chosenCells(s, growToMerges(s, v.sel.range), (r, c) => v.runningWidth(r, c)) : null;
    const what = { selection: sel ?? undefined, ignoreArea: opts.ignoreArea, file: '' };
    // (which objects are on the pages, and which pieces are, both worked out with that sheet the one measured)
    const pick = () => ({ on: opts.selection && !sel ? [] : objectsPrinted(s, this.printDeps(), what), printed: onPrintedPage(s, this.printDeps(), what) });
    const { on, printed } = opts.sheet === undefined ? pick() : v.asSheet(opts.sheet, pick);
    return cropSheetPictures(on, pixels, s, progress, printed);
  }

  /** putStructure, once the drawing's compound labels are looked at; the cell is the one selected when Insert was picked. */
  async insertChecked(contents: Contents): Promise<void> {
    const v = this.view, s = v.sheet, wb = this.book, at = { ...v.sel.active };
    if (!s || !wb) return;
    const m = s.mergeAt(at.r, at.c), r = m?.r1 ?? at.r, c = m?.c1 ?? at.c;
    // (a cell that takes no structure is said before the question, not after it)
    if (!isBlankDrawing(contents) && !textOfDrawing(contents) && this.refusesStructure(s, r, c)) return;
    if (!(await this.labelsFree([contents], 'inserted', wb, s, (row, col) => row === r && col === c))) return;
    if (v.sheet !== s || v.sel.active.r !== at.r || v.sel.active.c !== at.c) { this.host.flash('The structure was not inserted: another cell was selected while its label was checked. Try again.', 6000); return; }
    this.putStructure(contents);
  }

  /** Split view's Insert: a drawing into the selected cell, as pasting one would. */
  putStructure(contents: Contents): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || !this.book || !this.finishTyping()) return;
    if (isBlankDrawing(contents)) { this.host.flash('There is nothing to insert into the cell.'); return; }
    const m = s.mergeAt(v.sel.active.r, v.sel.active.c);
    const r = m?.r1 ?? v.sel.active.r, c = m?.c1 ?? v.sel.active.c;
    // (only text drawn: its words, as pasting it gives)
    const words = textOfDrawing(contents);
    if (words && r + words.rows <= MAX_ROWS) { this.edit('Insert Text', (sh) => sh.paste({ row: r, col: c }, words)); v.focus(); return; }
    if (this.refusesStructure(s, r, c)) return;
    if (!this.edit('Insert Structure', (sh) => sh.setStructure(r, c, contents))) return;
    this.host.flash(`Put the structure in ${cellName(r, c)}. Double-click it to change it.`);
    this.view.focus();
  }

  /**
   * Cells on the clipboard: those copied here (with where they came from), our own copy from another window, or null.
   * `wb`: the workbook the paste was started in (another can be showing once the clipboard is read).
   */
  private async readBlock(e: ClipboardEvent | null, wb: Workbook): Promise<{ got: ClipboardCells; block: CellBlock | null; fromClip: boolean } | null> {
    // (changed while another tab showed: Undo in the other workbook, a change put in by a look-up)
    this.endStaleCut();
    // (what the paste's own event holds is from before that copy)
    while (this.copying) { // bounded: one round for each copy asked for while this waits
      const copied = await this.copying;
      // (never what was copied since in its place: the paste was asked for these cells)
      if (copied === 'replaced') this.host.flash('Copy was used again while the cells to paste were being calculated, so nothing was pasted. Paste again.', 8000);
      if (copied !== true) return null;
      e = null;
    }
    let got: ClipboardCells;
    try {
      // (a cut pending: the clipboard's mark says whether it is still that copy, in browsers that can't keep our own cells)
      got = await this.host.readCells(e, !!this.clip?.cut);
    } catch (err) {
      this.host.flash('Could not read the clipboard: ' + String(err));
      return null;
    }
    // (and changed while the clipboard was read)
    this.endStaleCut();
    let block: CellBlock | null = null;
    let fromClip = false;
    // the copy made here: the clipboard's own cells are the very ones put there (when it has them), or, where it can't hold them,
    // its text is the same; text another program put there is never taken for a cut or copy made here
    // (the mark of a copy made here can survive in a table changed in another program and copied back: its text must be the same too)
    const sameText = got.text !== undefined && normalizeEol(got.text) === normalizeEol(this.clip?.text ?? '');
    // (a copy this browser could put on the clipboard as text alone: the text is all there is to know
    // it by, so text that reads the same is taken as it, as it was before there was a table to look for)
    const textIsOurs = !!this.clip?.textOnly && !!got.noHtml && sameText;
    const ours = this.clip && (!got.foreign || textIsOurs) && (got.own !== undefined ? got.own === this.clip.own : got.copyId !== undefined ? got.copyId === this.clip.id && sameText : sameText);
    if (this.clip && ours) {
      block = this.clip.block;
      fromClip = true;
    } else if (got.own) {
      try {
        const o = JSON.parse(got.own);
        if (o?.kind === OWN_KIND) {
          block = reviveBlock(o.block, o.book, wb, o.rich);
          if (Array.isArray(o.column)) for (const x of o.column) if (Array.isArray(x) && Number.isInteger(x[0]) && Number.isInteger(x[1])) markFromColumn(block.cells[x[0]]?.[x[1]]);
          const drawn = (x: CellBlock) => x.cells.reduce((n, row) => n + row.filter((c) => c?.structure).length, 0);
          const lost = drawn(o.block) - drawn(block);
          if (lost) this.host.flash(`${lost === 1 ? 'A structure' : `${lost} structures`} on the clipboard could not be read, so ${lost === 1 ? 'its cell is' : 'their cells are'} pasted without ${lost === 1 ? 'it' : 'them'}.`, 7000);
        }
      } catch {
        block = null;
      }
    }
    // (a text box copied from a slide is its words, not a structure)
    if (!block && got.drawing) block = textOfDrawing(got.drawing);
    if (!block && !got.drawing && got.text !== undefined && got.text !== '') {
      block = { ...pastedBlock(got.text, got.html), foreign: true };
    }
    return { got, block, fromClip };
  }

  /** Paste Special: some part of the copied cells, combined, skipping blanks or turned (see data-tools). */
  async pasteWith(o: PasteSpecialOptions): Promise<void> {
    const v = this.view;
    const s = v.sheet;
    const wb = this.book;
    if (!s || !wb || !this.finishTyping()) return;
    const R = { ...v.sel.range };
    const read = await this.readBlock(null, wb);
    if (!read) return;
    const { got, block, fromClip } = read;
    if (!block) { this.host.flash(got.drawing ? 'Paste Special pastes cells: the clipboard holds a drawing.' : 'Copy some cells first: Paste Special pastes cells.'); return; }
    if (block.rows * block.cols > MAX_BLOCK_CELLS) { this.host.flash('That is too many cells to paste at once.'); return; }
    if (fromClip && this.clip?.cut) { this.host.flash('Paste Special works on copied cells: copy them (Ctrl+C) rather than cut them.', 6000); return; }
    const at = { row: R.r1, col: R.c1 };
    // (as in Excel, cells that would run off the sheet aren't pasted at all, rather than only the part that fits)
    const rowsIn = o.transpose ? block.cols : block.rows, colsIn = o.transpose ? block.rows : block.cols;
    if (o.what !== 'widths' && (at.row + rowsIn > MAX_ROWS || at.col + colsIn > MAX_COLS)) {
      this.host.flash('The copied cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000);
      return;
    }
    // several cells over a merged block: as a plain paste, shown by unmerging it where all of the cells is pasted
    const area: Range = { r1: at.row, c1: at.col, r2: at.row + rowsIn - 1, c2: at.col + colsIn - 1 };
    const cells = o.what !== 'widths' && o.what !== 'validation' && o.what !== 'formats' && o.what !== 'notes';
    const merged = () => (cells ? coveredMerges(s, area, (i, j) => (o.transpose ? blockHolds(block, j, i) : blockHolds(block, i, j))) : []);
    let covered = merged();
    const unmerges = o.what === 'all' || o.what === 'no-borders';
    if (covered.length && !unmerges) { this.host.flash(underMergeText(covered[0]), 7000); return; }
    // (a structure is pasted by all but these, and by none that combines)
    const drawn = cells && (!o.op || o.op === 'none') && blockHasStructure(block);
    const put = (r: number, c: number) => (o.transpose ? block.cells[c - at.col]?.[r - at.row] : block.cells[r - at.row]?.[c - at.col]);
    // (with Skip Blanks the cells under a blank one stay as they are)
    const over = (r: number, c: number) => inRange(area, r, c) && (!o.skipBlanks || (o.transpose ? blockHolds(block, c - at.col, r - at.row) : blockHolds(block, r - at.row, c - at.col)));
    const spillInWay = () => drawn && this.refusesSpill(structureOnSpill(s, area, (r, c) => !!put(r, c)?.structure, over));
    // (asked about its labels once nothing else is in the way, and looked at again after the answer)
    if (spillInWay()) return;
    if (drawn && (!(await this.blockLabelsFree(block, fromClip, wb, s, over)) || spillInWay())) return;
    // (cells may have been merged while it asked)
    covered = merged();
    if (covered.length && !unmerges) { this.host.flash(underMergeText(covered[0]), 7000); return; }
    const src = fromClip && this.clip ? { sheet: this.clip.sheet, range: this.clip.range } : null;
    let target: Range = { r1: at.row, c1: at.col, r2: at.row, c2: at.col }, whole = true, passed = 0, covers = false;
    if (!this.editSheet(s, o.transpose ? 'Paste Transposed' : 'Paste Special', (sh) => {
      if (covered.length) sh.setMerges(sh.merges.filter((m) => !covered.includes(m)));
      target = pasteSpecial(sh, at, block, o, src, () => { whole = false; }, () => { passed++; }, () => { covers = true; });
    }, R, false, () => target)) return;
    const said = [
      whole ? '' : TOO_MANY_PIECES,
      whole && passed ? `${passed === 1 ? '1 cell was left as it was' : `${passed.toLocaleString('en-US')} cells were left as they were`}: only numbers can be added, subtracted, multiplied or divided.` : '',
      covers ? VALUES_UNDER : '',
    ].filter(Boolean).join(' ');
    if (said) this.host.flash(said, 7000);
    if (this.book === wb && v.sheet === s) v.select(target, { r: target.r1, c: target.c1 });
  }

  /**
   * Whether structures from elsewhere may go into a sheet, as far as their compound labels go (`over`: the cells
   * they take the place of; the host asks); false, too, when the sheet or its workbook is no longer there by the answer.
   */
  private async labelsFree(contents: Contents[], what: 'pasted' | 'inserted', wb: Workbook, s: Sheet, over: (r: number, c: number) => boolean): Promise<boolean> {
    if (!contents.length || !this.host.labelsAllow) return true;
    const replaced = new Set<string>();
    for (const [key, c] of s.cells) if (c.structure && over(rowOf(key), colOf(key))) replaced.add(`${s.name}!${cellName(rowOf(key), colOf(key))}`);
    if ((await this.host.labelsAllow(contents, what, replaced)) === false) return false;
    return this.book === wb && wb.sheets.includes(s);
  }

  /** The same for a block of cells: only one from elsewhere than this workbook brings compounds it may not have. */
  private blockLabelsFree(block: CellBlock, fromClip: boolean, wb: Workbook, s: Sheet, over: (r: number, c: number) => boolean): Promise<boolean> {
    if (fromClip && this.clip?.sheet.wb === wb) return Promise.resolve(true);
    const drawings = block.cells.flatMap((line) => (line ?? []).flatMap((c) => (c?.structure ? [c.structure.contents] : [])));
    return this.labelsFree(drawings, 'pasted', wb, s, over);
  }

  /** Paste at the selection: cells copied here, a drawing (into the active cell), or text from Excel and elsewhere. */
  async paste(e: ClipboardEvent | null, what: 'all' | 'values' | 'formats' = 'all'): Promise<void> {
    const v = this.view;
    const s = v.sheet;
    const wb = this.book;
    if (!s || !wb || !this.finishTyping()) return;
    // (the cell and range asked for: reading the clipboard can take a while, and another sheet be showing by then)
    const at = { ...v.sel.active };
    const R = { ...v.sel.range };
    const ink = what === 'all' ? this.pageInk?.paste(e) ?? false : false;
    if (ink === true || (ink && await ink)) { if (!this.canInk()) this.host.flash('Ink is drawn on a sheet, not on a dashboard.'); return; }
    if (v.sheet !== s) return;
    const read = await this.readBlock(e, wb);
    if (!read) return;
    const { got, fromClip, block } = read;
    if (!block && got.drawing) {
      // (Paste Values or Paste Formatting: a drawing is neither, and never takes a cell's formula or value away)
      if (what !== 'all') { this.host.flash(what === 'formats' ? 'There is no formatting to paste: the clipboard holds a drawing.' : 'There are no values to paste: the clipboard holds a drawing.'); return; }
      if (isBlankDrawing(got.drawing)) { this.host.flash('There is nothing to paste.'); return; }
      const m = s.mergeAt(at.r, at.c);
      const rr = m?.r1 ?? at.r, cc = m?.c1 ?? at.c;
      // (a formula typed while the clipboard was read goes in first: it may spill into this very cell)
      if (v.sheet === s) v.commitEdit();
      if (this.refusesStructure(s, rr, cc)) return;
      if (!(await this.labelsFree([got.drawing], 'pasted', wb, s, (r, c) => r === rr && c === cc))) return;
      // (the cell may have changed meanwhile)
      if (this.refusesStructure(s, rr, cc)) return;
      if (!this.editSheet(s, 'Paste Structure', (sh) => sh.setStructure(rr, cc, got.drawing!), { r1: rr, c1: cc, r2: rr, c2: cc })) return;
      this.host.flash(`Pasted the structure into ${cellName(rr, cc)}. Double-click it to change it.${got.drawingNote ? ` ${got.drawingNote}` : ''}`, got.drawingNote ? 8000 : undefined);
      return;
    }
    if (!block) { this.host.flash(got.picture ? 'Pictures can\'t go in a cell yet: paste structures, or text from Excel.' : 'There is nothing to paste.'); return; }
    // cells cut here move, onto this sheet or another of the workbook (onto one of another workbook they are copied there, and emptied where they were);
    // known before typing in progress goes in, which ends the cut
    let cutClip = fromClip && this.clip?.cut ? this.clip : null;
    // (cells cut when the paste began go in once, though they come to be copied: what was asked about is what is pasted)
    const once = !!cutClip;
    /** Where the cells go and what is in the way there (said, and null). */
    const plan = () => {
      // a block pasted on a larger selection that holds it a whole number of times is repeated (as in
      // Excel); cut cells move once, whatever is selected
      // (one merged block selected is one cell: several copied cells go in once, from its top left cell; a single one below)
      const merge = block.rows * block.cols > 1 ? s.mergeAt(R.r1, R.c1) : null;
      const oneCell = !!merge && merge.r1 === R.r1 && merge.c1 === R.c1 && merge.r2 === R.r2 && merge.c2 === R.c2;
      const selRows = oneCell ? 1 : R.r2 - R.r1 + 1, selCols = oneCell ? 1 : R.c2 - R.c1 + 1;
      let timesR = !once && selRows % block.rows === 0 && selRows < MAX_ROWS ? selRows / block.rows : 1;
      let timesC = !once && selCols % block.cols === 0 && selCols < MAX_COLS ? selCols / block.cols : 1;
      // (whole columns are read as far as the cells in use: pasted on as many whole columns, they go in once)
      const F = block.extras?.full;
      if (F && F.r1 === 0 && F.r2 >= MAX_ROWS - 1 && selRows >= MAX_ROWS && selCols === F.c2 - F.c1 + 1) timesC = 1;
      if (F && F.c1 === 0 && F.c2 >= MAX_COLS - 1 && selCols >= MAX_COLS && selRows === F.r2 - F.r1 + 1) timesR = 1;
      // (as many cells as a copy takes at most, a block alone or repeated: more would keep the sheet busy for minutes)
      if (timesR * timesC * block.rows * block.cols > MAX_BLOCK_CELLS) { this.host.flash('That is too many cells to paste at once. Copy fewer cells, or select fewer to fill.'); return null; }
      const top = R.r1, left = R.c1;
      const target: Range = { r1: top, c1: left, r2: top + block.rows * timesR - 1, c2: left + block.cols * timesC - 1 };
      // cut cells only move whole, as in Excel: pasting just their values or formatting would empty
      // the old place of what isn't pasted (review: Cut then Paste Formatting deleted the values)
      if (cutClip && what !== 'all') { this.host.flash(`${what === 'values' ? 'Paste Values' : 'Paste Formatting'} works on copied cells: copy them (Ctrl+C) rather than cut them.`, 6000); return null; }
      const cut = cutClip && cutClip.sheet.wb === wb && wb.sheets.includes(cutClip.sheet) ? cutClip : null;
      // (cut in another workbook: the cells as they are now, a note changed since the cut with them, since they are emptied there)
      const b = cutClip && !cut && cutClip.sheet.wb.sheets.includes(cutClip.sheet) ? keepExtras(cutClip.sheet.copy(cutClip.range), cutClip.sheet, cutClip.range) : block;
      // cut cells that would run off the sheet aren't moved (as in Excel), so none are lost (#372);
      // from another workbook too, where they would be emptied there after the paste
      if (cutClip && !moveFits(cutClip.range, { row: top, col: left })) {
        this.host.flash('The cut cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000);
        return null;
      }
      // (as in Excel, which won't put a table over part of another)
      const table = cut && cut.sheet.tablesCut(cut.range, s, top - cut.range.r1, left - cut.range.c1).inTheWay;
      if (table) { this.host.flash(`The cut table would overlap table ${table.name} (${rangeName(table.range)}). Paste it somewhere else.`, 6000); return null; }
      const split = cut && cut.sheet.dataTableSplit(cut.range, s, top - cut.range.r1, left - cut.range.c1);
      if (split) { this.host.flash(`The cut cells would cover part of the data table in ${rangeName(split)}, and part of a data table can’t be changed. Paste them somewhere else.`, 6000); return null; }
      const input = cut && cut.sheet.dataTableInputLeft(cut.range, s);
      if (input) { this.host.flash(`The cut data table tries its values in ${rangeName(input)}, which is not among the cells cut. Cut that cell too, or paste on the same sheet.`, 7000); return null; }
      const hidden = cut && cut.sheet.dataTableInputUnder(cut.range, s, top - cut.range.r1, left - cut.range.c1);
      if (hidden) { this.host.flash(`The cut data table tries its values in ${rangeName(hidden)}, which it would cover there. Paste it somewhere else.`, 6000); return null; }
      // copied cells that would run off the sheet aren't pasted at all either (as in Excel), rather than only the part that fits
      if (target.r2 >= MAX_ROWS || target.c2 >= MAX_COLS) {
        this.host.flash('The copied cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000);
        return null;
      }
      // several cells pasted over a merged block: what would sit unseen under it is shown by unmerging it, as
      // Excel does (Paste Values changes no cells' layout: it says why it can't)
      // (cells moved take their own merged cells along, so those are not in the way)
      const covered = what === 'formats' || b.rows * b.cols === 1 ? [] : coveredMerges(s, target, (i, j) => blockHolds(b, i % b.rows, j % b.cols))
        .filter((m) => !(cut?.sheet === s && m.r1 >= cut.range.r1 && m.r2 <= cut.range.r2 && m.c1 >= cut.range.c1 && m.c2 <= cut.range.c2));
      if (covered.length && what === 'values') { this.host.flash(underMergeText(covered[0]), 7000); return null; }
      // (one cell pasted over a filtered list goes in the records that show)
      const out = b.rows === 1 && timesR > 1 ? s.filteredOut() : () => false;
      // (a formula typed while the clipboard was read goes in first, as for a drawing: it may spill into these very cells)
      if (v.sheet === s) v.commitEdit();
      if (what !== 'formats' && blockHasStructure(b) && this.refusesSpill(structureOnSpill(s, target,
        (r, c) => !!b.cells[(r - top) % b.rows]?.[(c - left) % b.cols]?.structure && !out(r),
        (r, c) => (inRange(target, r, c) && !out(r)) || (cut?.sheet === s && inRange(cut.range, r, c))))) return null;
      // (one cell pasted over merged blocks fills each block's top left cell: the hidden cells under it take
      // only the look, for the block's edges, so no value sits there unseen)
      const under = b.rows === 1 && b.cols === 1 && timesR * timesC > 1 ? s.underMerge(target) : () => false;
      return { cut, b, timesR, timesC, top, left, target, covered, out, under };
    };
    let to = plan();
    if (!to) return;
    // (typing that went in just now ended the cut, which this paste still moves; what ends it from here on makes a copy of it)
    const held = this.clip;
    // (asked about its labels once nothing else is in the way, and looked at again after the answer, as cells may have changed meanwhile)
    if (what !== 'formats' && blockHasStructure(to.b)) {
      const { target: T, out: hidden, under: below } = to, ended = cutClip && cutClip !== held ? cutClip : null, was = ended && cellsIn(ended.sheet, ended.range);
      if (!(await this.blockLabelsFree(to.b, fromClip, wb, s, (r, c) => inRange(T, r, c) && !hidden(r) && !below(r, c)))) return;
      // (cut cells changed while the question was open are copied, not moved, as when changed before the paste)
      this.endStaleCut();
      // (and so are those of a cut given up, or followed by another copy, meanwhile)
      // (or, where typing had ended the cut before the question, those that are others now)
      if (cutClip && (this.clip !== held || (ended && was && !sameCells(was, cellsIn(ended.sheet, ended.range))))) cutClip = null;
      to = plan();
      if (!to) return;
    }
    const { cut, b, timesR, timesC, top, left, target, covered, out, under } = to;
    let whole = true, covers = false, unmerged = false;
    if (!this.editSheet(s, cut ? 'Move' : 'Paste', (sh) => {
      if (covered.length) sh.setMerges(sh.merges.filter((m) => !covered.includes(m)));
      if (cut) {
        // moving: the old place is emptied first (where it doesn't overlap the new one)
        cut.sheet.moveTo(cut.range, sh, { row: top, col: left });
        return;
      }
      const again: number[] = [];
      for (let i = 0; i < timesR; i++) for (let j = 0; j < timesC; j++) {
        if (out(top + i)) continue;
        const hidden = under(top + i, left + j);
        if (!hidden || (what !== 'values' && !b.foreign)) sh.paste({ row: top + i * b.rows, col: left + j * b.cols }, b, hidden ? 'formats' : what, again);
      }
      sh.takeColumns(again);
      if (b.extras && what !== 'values') whole = pasteExtras(sh, b.extras, b, { row: top, col: left, down: timesR, across: timesC, skip: b.rows === 1 && timesR > 1 ? out : undefined, covers: () => { covers = true; }, unmerged: () => { unmerged = true; } }, { merges: true, conditional: true, validation: what === 'all' });
    }, R, false, () => target)) return;
    // (said where a cut says nothing of it below)
    const noPictures = !cut && !cutClip && what !== 'formats' && b.from !== wb && b.cells.some((row) => row.some((x) => x?.rich && x.input === '#VALUE!'));
    // (all there is to say goes in one message: a second one would take the place of the first)
    const say = [whole ? '' : TOO_MANY_PIECES, covers ? VALUES_UNDER : ''].filter(Boolean);
    if (noPictures) say.push('Pictures placed in cells were not pasted: they stay in the workbook that holds them.');
    // (two workbooks keep their own lists of changes, so this is one step in each: Undo in a workbook takes back its part)
    let pictures = 0;
    if (cutClip && !cut && this.editSheet(cutClip.sheet, 'Cut', (sh) => {
      // (a picture placed in a cell is in its workbook's file, and stays: it can't go along)
      const stay = sh.keysIn(cutClip.range).flatMap((k) => { const c = sh.cells.get(k); return c?.rich && !c.input?.startsWith('=') ? [[k, { ...c }, sh.notes.get(k)] as const] : []; });
      pictures = stay.length;
      sh.clear(cutClip.range, 'all');
      for (const [k, c, note] of stay) { sh.setCell(rowOf(k), colOf(k), c); if (note) sh.setNote(rowOf(k), colOf(k), note); }
      // (its merged cells and rules went along too, unless there were too many pieces to paste: then they stay here)
      if (b.extras && whole) pasteExtras(sh, { ...blockExtras(sh, cutClip.range), merges: [], conditional: [], validation: [] }, { rows: cutClip.range.r2 - cutClip.range.r1 + 1, cols: cutClip.range.c2 - cutClip.range.c1 + 1 }, { row: cutClip.range.r1, col: cutClip.range.c1 }, { merges: !unmerged, conditional: true, validation: true });
    })) {
      if (pictures) say.unshift(pictures === 1 ? 'The picture placed in a cell stays there: it can’t go to another workbook.' : 'The pictures placed in cells stay there: they can’t go to another workbook.');
      if (unmerged && what !== 'values') say.push('Cells in a table can’t be merged: the merged cells stay merged in the other workbook.');
      say.unshift('Pasted here, and cleared from the other workbook. Undo in each workbook takes back its part.');
    }
    if (cutClip) { this.clip = null; v.copied = null; }
    const ended = this.endedCut;
    if (ended && !cutClip && (got.own !== undefined ? got.own === ended.own : got.copyId === ended.id || (fromClip && this.clip?.id === ended.id))) say.unshift('The cells were copied here, not moved: they were changed after they were cut.');
    if (say.length) this.host.flash(say.join(' '), say.length > 1 ? 9000 : whole && !covers ? 6000 : 7000);
    if (this.book === wb && v.sheet === s) v.select(target, { r: top, c: left }, { r: top, c: left });
    // text from elsewhere (not cells copied here): SMILES in it is drawn
    if (!fromClip && !got.own && what !== 'formats') void this.pastedSmiles(s, target, out);
  }

  /**
   * Copy as SMILES: the structures in the selection, one per line. `leftOut` is told, when some were
   * copied and others refused (an atom with too many bonds), how many were left out and why, for the
   * message saying what was copied. (`again`: the structures asked for, once the chemistry's answers came:
   * the same ones, whatever is selected or moved by then, and typing begun meanwhile goes on.)
   */
  async copySmiles(leftOut?: (note: string) => void, again?: { s: Sheet; asked: Structure[] }): Promise<string | null> {
    const v = this.view;
    const s = again?.s ?? v.sheet;
    if (!s || (!again && !this.finishTyping())) return null;
    if (!again && !v.areas().some((a) => s.clip(a))) return null;
    const asked = again?.asked ?? [...this.keysSelected(s, (a) => s.clip(a))].flatMap((k) => {
      const st = s.hiddenRows.has(rowOf(k)) || s.hiddenCols.has(colOf(k)) ? undefined : s.cells.get(k)?.structure;
      return st ? [st] : [];
    });
    const out: string[] = [];
    let busy = false;
    let failure: ChemistryEngineError | undefined;
    // (the first structure that couldn't be read for another reason, a structure the engine refuses)
    let other: CellError | undefined;
    let refused = 0;
    /** Whether a structure was left out for being hidden whole (then there is nothing to copy, not nothing selected). */
    let allHidden = false;
    /** Each reason a structure was refused, once. */
    const why = new Set<string>();
    for (const whole of asked) {
      // (only what is shown, as Copy As Molfile and Copy As CDXML: hidden text boxes, shapes and ChemDraw objects stay out)
      const st = shownStructure(whole, this.book?.drawingStyle ?? ACS_1996);
      if (st !== whole && !st.contents.atoms.length) { allHidden = true; continue; }
      // (a polymer's SMILES says which atoms repeat: one unit with its ends would be another compound; one with a label that can't
      // be read is refused below as any structure is)
      let polymer: string | null | undefined;
      try { polymer = await this.host.polymerSmiles?.(st.contents, s.wb.drawingStyle ?? ACS_1996); } catch (e) {
        // (the engine stopped, and nothing is copied, as for any structure; or it can't take one this size, which is left out)
        const text = e instanceof Error ? e.message : String(e);
        if (isEngineMessage(text)) { failure ??= new ChemistryEngineError('#N/A', text); continue; }
        other ??= new CellError('#N/A', text); refused++; why.add(text.replace(/\.$/, ''));
        continue;
      }
      if (polymer && !structureMolfile(st.contents, s.wb.drawingStyle ?? ACS_1996).unknown) { out.push(polymer); continue; }
      const p = this.chem.structure(st, s.wb.drawingStyle);
      if (isError(p)) {
        if (p.code === '#BUSY!') busy = true;
        else if (p instanceof ChemistryEngineError) failure ??= p;
        else { other ??= p; refused++; why.add((p.detail || p.code).replace(/\.$/, '')); }
        continue;
      }
      out.push(p.smiles);
    }
    if (busy) {
      await this.chem.settled();
      return this.copySmiles(leftOut, { s, asked });
    }
    // (a failed engine could not read the structures: say so, rather than copy some of them)
    if (failure) { this.host.flash(`${failure.detail} No SMILES were copied.`, 10000); return null; }
    if (!out.length) {
      // (said here, so the reason a structure was refused is not followed by a second, generic message)
      this.host.flash(other ? `No SMILES were copied: ${other.detail || other.code}` : allHidden ? NOTHING_TO_COPY : 'Select cells with structures in them to copy their SMILES.', other ? 10000 : undefined);
      return null;
    }
    if (other) leftOut?.(`${refused} structure${refused === 1 ? ' was' : 's were'} left out (${[...why].join('; ')}).`);
    return out.join('\n');
  }

  // ---------------------------------------------------------------- undo

  /** The name of the step Undo (or Redo) would take back: null with none, '' when it has no name. */
  history(redo = false): string | null {
    const wb = this.book;
    if (!wb || !(redo ? wb.canRedo() : wb.canUndo())) return null;
    return redo ? wb.redoLabel : wb.undoLabel;
  }

  undo(): void {
    const wb = this.book;
    if (!wb) return;
    this.view.cancelEdit();
    const p = wb.undo();
    if (!p) { this.host.flash('Nothing to undo.'); return; }
    this.showPlace(p);
  }

  redo(): void {
    const wb = this.book;
    if (!wb) return;
    this.view.cancelEdit();
    const p = wb.redo();
    if (!p) { this.host.flash('Nothing to redo.'); return; }
    this.showPlace(p);
  }

  private showPlace(p: { sheet: Sheet; sel: Range }): void {
    const wb = this.book!;
    const i = wb.sheets.indexOf(p.sheet);
    if (i >= 0 && i !== wb.active) this.view.goSheet(i);
    this.view.refresh();
    if (i >= 0) this.view.select(p.sel, { r: p.sel.r1, c: p.sel.c1 });
    // (the Fields window shows the PivotTable as Undo or Redo left it)
    this.pivots.workbookChanged();
    this.queries.workbookChanged();
  }

  selectAll(): void {
    this.view.selectAll();
  }

  // ---------------------------------------------------------------- right-click menu

  private contextMenu(x: number, y: number, where: 'cell' | 'row' | 'col'): void {
    const v = this.view;
    const s = v.sheet!;
    const R = v.sel.range;
    const overrides = this.keysSelected(s).some((k) => s.isOverride(rowOf(k), colOf(k)));
    const structure = !!s.cell(v.sel.active.r, v.sel.active.c)?.structure;
    // the same menu as the Canvas's: Title Case names, each command's key, groups that open beside their row
    const act = (label: string, run: () => void, cmd?: string, more: { disabled?: boolean; key?: string } = {}): MenuItem => ({ label, run, cmd, ...more });
    // a row that opens a menu of its own (a gallery) beside it
    const opens = (label: string, open: (x: number, y: number) => void): MenuItem => ({ label, run: (r) => open(r.right - 2, r.top - 5), opens: true });
    const items: MenuItem[] = [
      // Cut, Copy, Paste and Delete in a row, as every mode's menu starts (UI audit U13)
      { row: [{ cmd: 'cut', label: 'Cut' }, { cmd: 'copy', label: 'Copy' }, { cmd: 'paste', label: 'Paste' }, { cmd: 'clear-contents', label: 'Delete' }] },
      null,
      act('Paste Values', () => void this.paste(null, 'values')),
      act('Paste Special…', () => this.run('paste-special'), 'paste-special'),
      null,
    ];
    if (where === 'row') {
      items.push(act('Insert Rows Above', () => this.insertCells('row'), 'insert-cells'), act('Delete Rows', () => this.deleteCells('row'), 'delete-cells'),
        act('Hide Rows', () => this.hide('row', true), 'hide-rows'), act('Show Hidden Rows', () => this.hide('row', false), 'unhide-rows'),
        act('Row Height…', () => void this.askSize('row')), act('Fit Height to Contents', () => v.autoFitLines('row', R.r1, this.reachOf(R, 'row'))));
    } else if (where === 'col') {
      items.push(act('Insert Columns to the Left', () => this.insertCells('col'), 'insert-cells'), act('Delete Columns', () => this.deleteCells('col'), 'delete-cells'),
        act('Hide Columns', () => this.hide('col', true), 'hide-cols'), act('Show Hidden Columns', () => this.hide('col', false), 'unhide-cols'),
        act('Column Width…', () => void this.askSize('col')), act('Fit Width to Contents', () => v.autoFitLines('col', R.c1, this.reachOf(R, 'col'))));
      if (s.colDefs.has(R.c1)) items.push(act('Change the Column\'s Formula…', () => void this.editColumnFormula(R.c1)), act('Convert Column to Values', () => void this.freezeColumn(R.c1)));
    } else {
      // in a PivotTable, its own commands first, as Excel's menu has them
      const pivot = this.pivots.contextItems(x, y);
      if (pivot) items.push(...fromTuples(pivot), null);
      const q = this.queries.here();
      if (q) items.push(act('Refresh', () => void this.queries.refresh(q).then((p) => this.host.flash(p ?? `Refreshed ${q.name}.`, p ? 8000 : 2500))), act('Edit Query…', () => this.queries.editor(q, null, false)), null);
      if (s.cell(v.sel.active.r, v.sel.active.c)?.compound) {
        items.push({ label: 'Data Type', items: [
          opens('Insert Data', (px, py) => this.compounds.insertMenu(px, py)),
          act('Refresh', () => void this.compounds.refreshCards()),
          act('Convert to Text', () => this.compounds.toText()),
        ] }, null);
      }
      items.push(act('Insert…', () => this.insertCells(), 'insert-cells'), act('Delete…', () => this.deleteCells(), 'delete-cells'), act('Clear Contents', () => v.clearSelection(), undefined, { key: 'Delete' }));
      // notes and comments, as Excel's right-click menu has them
      const note = s.noteAt(v.sel.active.r, v.sel.active.c);
      items.push(null);
      if (!note) items.push(act('New Comment', () => void this.notes.newComment(), 'new-comment'), act('New Note', () => void this.notes.newNote(), 'new-note'));
      else if (note.kind === 'comment') items.push(act('Show Comment', () => this.notes.edit()), act('Delete Comment', () => this.notes.remove()));
      else items.push(act('Edit Note', () => this.notes.edit()), act('Delete Note', () => this.notes.remove()), act(note.shown ? 'Hide Note' : 'Show Note', () => this.notes.toggleShown()));
      items.push(act('Pick From Drop-down List…', () => v.openDropDown()));
      // links, as Excel's right-click menu has them
      const link = v.linkOf(v.sel.active.r, v.sel.active.c);
      items.push(null);
      if (link) items.push(...linkMenuLines(link, () => void this.run('insert-link'), () => this.run('remove-link')).map((l, i): MenuItem => ({ label: l.label, run: l.run, ...(i === 0 ? { cmd: 'insert-link' } : {}), ...(l.title ? { title: l.title } : {}) })));
      else items.push(act('Link…', () => void this.run('insert-link'), 'insert-link'));
    }
    items.push(null,
      act('Sort Smallest to Largest', () => void this.sort(false)),
      act('Sort Largest to Smallest', () => void this.sort(true)),
      act('Custom Sort…', () => this.run('custom-sort')),
      act(s.filter ? 'Filter Off' : 'Filter', () => this.toggleFilter(), 'filter'),
      null,
      // the chemistry commands in one group, so the menu fits a laptop's window
      { label: 'Chemistry', items: [
        act(structure ? 'Change Structure…' : 'Draw Structure…', () => this.drawStructure(v.sel.active.r, v.sel.active.c)),
        act('Structure from Name or SMILES…', () => void this.structureFromName(), 'structure-from-name'),
        act('Insert Property Columns…', () => void this.propertyColumns()),
        act('Isotope Pattern…', () => void this.isotopePattern()),
        { label: 'Formula Style', items: [
          act(this.chemShown() ? 'Turn Off for These Cells' : 'Turn On for These Cells', () => this.run('format-chem')),
          { label: 'AutoFormat Chemical Formulas (CH2Cl2 → CH₂Cl₂)', run: () => s.wb.edit('AutoFormat Chemical Formulas', () => s.wb.setAutoChem(!s.wb.autoChem)), checked: s.wb.autoChem },
        ] },
        act('Reset to Calculated', () => this.resetCalculated(), undefined, { disabled: !overrides }),
      ] },
      null,
      opens('Conditional Formatting', (px, py) => this.formatting.conditionalMenu(px, py)),
      act('Data Validation…', () => this.validation.dialog()),
    );
    const table = this.tableHere();
    if (table) {
      items.push(
        opens('Table Style', (px, py) => this.formatting.tableMenu(px, py, (style) => this.formatting.setTable(table, { style }, 'Table Style'))),
        act(table.totals ? 'Remove the Totals Row' : 'Add a Totals Row', () => this.formatting.toggleTotals(table)),
        act('Convert Table to Range', () => this.formatting.convertToRange(table)),
      );
    } else items.push(opens('Format as Table', (px, py) => this.formatting.tableMenu(px, py)));
    // Escape puts the keys back on the cell
    const back = document.activeElement;
    showContextMenu(x, y, items, { run: (cmd) => this.run(cmd), escaped: () => { if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true }); } });
  }

  private async askSize(kind: 'row' | 'col'): Promise<void> {
    const v = this.view, s = v.sheet!;
    const on = v.place(), areas = lineAreas(v.areas(), kind);
    const size = (i: number) => (kind === 'row' ? v.rowHeight(i) : v.colWidth(i));
    const cur = size(kind === 'row' ? areas[0].r1 : areas[0].c1);
    // (empty where they differ, as Excel shows it: OK with nothing typed changes none)
    const differ = areas.some((a) => {
      const end = lastLine(a, kind, kind === 'row' ? s.lastRow : s.lastCol);
      for (let i = kind === 'row' ? a.r1 : a.c1; i <= end; i++) if (Math.round(size(i)) !== Math.round(cur)) return true;
      return false;
    });
    const ans = await ask(kind === 'row' ? 'Row Height' : 'Column Width', [{ name: 'px', label: kind === 'row' ? 'Height' : 'Width', value: differ ? '' : String(Math.round(cur)), type: 'number', unit: 'pixels' }]);
    // (a cleared box is no size, not a size of nothing)
    const n = ans && ans.px.trim() !== '' ? Number(ans.px) : NaN;
    if (!ans || !Number.isFinite(n) || n < 0) return;
    const shut = Math.round(n) === 0 && (kind === 'row' ? 'Hide Rows' : 'Hide Columns');
    // (on the sheet it was asked for, whichever is showing now)
    this.editOn(shut || (kind === 'row' ? 'Row Height' : 'Column Width'), (sh) => sizeLines(sh, kind, areas.map((a) => [kind === 'row' ? a.r1 : a.c1, this.reachOf(a, kind, sh)]), Math.min(2000, n)), on);
    v.focus();
  }

  /** Change the formula a property column works out (the override for a whole column). */
  private async editColumnFormula(col: number): Promise<void> {
    const s = this.view.sheet!;
    const d = s.colDefs.get(col);
    if (!d) return;
    const ans = await ask(`Formula for column ${colName(col)}`, [{ name: 'f', label: `Row ${d.firstRow + 1}`, value: d.formula }], {
      note: 'Each row below gets the same formula, moved down a row at a time. Cells typed over keep their own values.',
    });
    const f = ans?.f.trim();
    if (!f || this.view.sheet !== s || !this.book) return;
    const formula = f.startsWith('=') ? f : `=${f}`;
    const problem = this.book.formulaProblem(formula);
    if (problem) { this.host.flash(`That formula can't be read: ${problem}`, 8000); return; }
    this.edit('Column Formula', (sh) => sh.setColDef(col, { ...d, formula }));
  }

  /** A property column becomes plain values (as they show now; results still being worked out are waited for). */
  private async freezeColumn(asked: number): Promise<void> {
    const s = this.view.sheet!;
    if (!s.colDefs.has(asked)) return;
    // (the column, should columns go in or out before it while its results come)
    const place = s.follow(0, asked, true);
    try { await this.freezeAt(s, place); } finally { place.stop(); }
  }

  private async freezeAt(s: Sheet, place: ReturnType<Sheet['follow']>): Promise<void> {
    let col = place.at!.col;
    const busy = () => {
      for (let r = s.colDefs.get(col)!.firstRow; r <= s.lastDataRow; r++) {
        if (s.isOverride(r, col)) continue;
        const val = s.values.get(keyOf(r, col));
        if (isError(val) && (val as CellError).code === '#BUSY!') return true;
      }
      return false;
    };
    if (busy() || this.chem.busy) {
      this.book!.recalc();
      do {
        await this.chem.settled();
        // (the sheet or the column may have changed meanwhile)
        if (this.view.sheet !== s || !this.book || !place.at || !s.colDefs.has(place.at.col)) {
          this.host.flash('The sheet or its column changed while the results were being calculated, so the formulas were kept. Try again.', 8000);
          return;
        }
        col = place.at.col;
        this.book.recalc();
      } while (this.chem.busy);
    }
    const d = s.colDefs.get(col)!;
    for (let r = d.firstRow; r <= s.lastDataRow; r++) {
      if (s.isOverride(r, col)) continue;
      const failure = s.chemistryFailureAt(keyOf(r, col));
      if (!failure) continue;
      this.host.flash(`${failure.detail} The formulas were kept, because their values could not be calculated.`, 10000);
      return;
    }
    let errors = 0, unfinished = 0;
    this.edit('Convert Column to Values', (sh) => {
      for (let r = d.firstRow; r <= s.lastDataRow; r++) {
        // (the column's number format and formula look go with its definition: each cell takes them as its own)
        const style = d.style ? sh.styleAt(r, col) : sh.cell(r, col)?.style;
        if (sh.isOverride(r, col) || sh.cell(r, col)?.structure) {
          if (d.style) sh.setCell(r, col, { ...sh.cell(r, col), style });
          continue;
        }
        const val = sh.values.get(keyOf(r, col));
        const cell = sh.cell(r, col);
        // an error (#N/A…) is kept as its text: a cell can't hold one as a plain value; a result not worked out yet is left empty
        const pending = isError(val) && (val as CellError).code === '#BUSY!';
        if (pending) unfinished++;
        else if (isError(val)) errors++;
        // (text stays text: 00123, TRUE or 5% worked out as text would be read back as a number or a yes/no value)
        const input = val === undefined || val === null || pending ? undefined : isError(val) ? (val as CellError).code
          : typeof val === 'string' ? textInput(val) : plainText(val);
        sh.setCell(r, col, { ...cell, input, ...(style ? { style } : {}) });
      }
      sh.setColDef(col, undefined);
    });
    if (errors) this.host.flash(`${errors === 1 ? 'One cell contained an error' : `${errors} cells contained errors`}, kept as text.`, 6000);
    if (unfinished) this.host.flash(`${unfinished === 1 ? 'One result was' : `${unfinished} results were`} not calculated yet, so ${unfinished === 1 ? 'its cell is' : 'those cells are'} empty.`, 6000);
  }

  // ---------------------------------------------------------------- the side panel and ribbon state

  private selectionChanged(): void {
    this.pageInk?.update();
    this.showActive();
    this.analysis.selectionChanged();
    this.pivots.selectionChanged();
    this.schedulePanel();
  }

  /** The panel's parts are being put in: what leaves it then isn't left by the person. */
  private panelBuilding = false;
  private schedulePanel(): void {
    if (this.panelQueued) return;
    this.panelQueued = true;
    requestAnimationFrame(() => {
      this.panelQueued = false;
      // (a press on one of its buttons that also put in what was typed: built again once the click is through)
      if (this.panelPressed) this.panelLate = true; else this.renderPanel();
      this.showRibbonState();
      this.chartGallery.refresh(true);
    });
  }

  /** On a dashboard sheet the ribbon shows the Dashboard tab (and Chart while a chart tile is picked)
   *  instead of the cell tabs, and the formula bar hides. True when the sheet is a dashboard. */
  private dashRibbon(s: Sheet): boolean {
    const tab = (n: string) => this.ribbon.querySelector<HTMLButtonElement>(`[data-sh-tab=${n}]`)!;
    const selected = this.ribbon.querySelector<HTMLButtonElement>('[data-sh-tab][aria-selected=true]')?.dataset.shTab;
    const on = !!s.dashboard;
    document.querySelector<HTMLElement>('#formula-bar')!.hidden = on || !formulaBarPrefs.shown;
    tab('home').hidden = on;
    tab('formulas').hidden = on;
    tab('draw').hidden = on;
    tab('data').hidden = on;
    tab('dashboard').hidden = !on;
    if (!on) {
      if (selected === 'dashboard') this.showRibbonTab('home');
      this.dashShown = null;
      return false;
    }
    tab('table').hidden = true;
    tab('pivot').hidden = true;
    const t = this.view.dash.pickedTile;
    const chart = t?.kind === 'chart';
    tab('chart').hidden = !chart;
    if (this.dashShown !== s || selected === 'home' || selected === 'formulas' || selected === 'draw' || selected === 'data' || selected === 'pivot' || selected === 'table' || (selected === 'chart' && !chart)) this.showRibbonTab('dashboard');
    if (chart && this.chartShown !== t.id) this.showRibbonTab('chart');
    this.chartShown = chart ? t.id : null;
    this.dashShown = s;
    return true;
  }

  /** The ribbon shows the active cell's look (Bold pressed, its number format…). */
  private showRibbonState(): void {
    const s = this.view.sheet;
    if (!s) return;
    if (this.dashRibbon(s)) return;
    const { r, c } = this.view.sel.active;
    const st = s.styleAt(r, c) ?? {};
    // (some buttons are on two tabs, as in Excel: Filter on Home and on Data)
    this.showStatusBar();
    // commands that cannot run here are greyed, with the reason in the tooltip (S15, S85)
    paintCanRun(this.ribbon.querySelectorAll<HTMLButtonElement>('button[data-sh]'), 'sh', (n) => this.cannotRun(n, true));
    const press = (name: string, on: boolean) => {
      for (const b of document.querySelectorAll(`#sheet-ribbon [data-sh="${cssEscape(name)}"], #sheet-statusbar [data-sh="${cssEscape(name)}"]`)) {
        if (b instanceof HTMLInputElement) b.checked = on;
        else b.setAttribute('aria-pressed', String(on));
      }
    };
    // while typing: the look where the caret is
    press('cell-bold', this.view.typingHas('bold') ?? !!st.bold);
    press('cell-italic', this.view.typingHas('italic') ?? !!st.italic);
    press('cell-underline', this.view.typingHas('underline') ?? !!st.underline);
    press('cell-strike', this.view.typingHas('strike') ?? !!st.strike);
    press('cell-sub', st.pos === 'sub');
    press('cell-sup', st.pos === 'sup');
    press('align-left', st.align === 'left');
    press('align-center', st.align === 'center');
    press('align-right', st.align === 'right');
    press('wrap', !!st.wrap);
    press('format-chem', this.chemShown());
    press('filter', !!s.filter);
    press('freeze-header', s.frozen.rows > 0);
    press('split-window', !!s.split && !s.frozen.rows && !s.frozen.cols);
    for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="split-window"]')) m.setAttribute('aria-checked', String(!!s.split));
    press('merge-cells', !!s.mergeAt(r, c));
    press('show-all-notes', this.notes.showAll);
    press('circle-invalid', this.view.circleInvalid);
    press('show-page-breaks', this.view.showPageBreaks);
    press('print-gridlines', !!s.pageSetup?.gridlines);
    press('print-headings', !!s.pageSetup?.headings);
    const layout = s.viewOpts?.layout ?? 'normal';
    press('view-normal', layout === 'normal');
    press('view-page-layout', layout === 'pageLayout');
    press('view-break-preview', layout === 'pageBreakPreview');
    press('view-gridlines', s.viewOpts?.gridlines !== false);
    press('view-headings', s.viewOpts?.headings !== false);
    press('view-formula-bar', formulaBarPrefs.shown);
    const fontBox = this.ribbon.querySelector<HTMLInputElement>('#sh-font');
    if (fontBox && document.activeElement !== fontBox) {
      const minor = themeOf(this.book?.theme).minor;
      fontBox.value = st.font ?? minor;
      fontBox.placeholder = minor;
    }
    // the Sparkline tab shows while the active cell has a sparkline
    const spark = this.sparks.here();
    const stab = this.ribbon.querySelector<HTMLButtonElement>('[data-sh-tab=sparkline]');
    if (stab) {
      if (!spark && stab.getAttribute('aria-selected') === 'true') this.showRibbonTab('insert');
      stab.hidden = !spark;
      if (spark && spark.group.id !== this.sparkShown) this.showRibbonTab('sparkline');
      this.sparkShown = spark?.group.id ?? null;
      if (spark) {
        const g = spark.group;
        for (const k of ['line', 'column', 'winloss'] as const) press(`spark-type-${k}`, g.kind === k);
        for (const box of this.ribbon.querySelectorAll<HTMLInputElement>('[data-spark-opt]')) {
          const opt = box.dataset.sparkOpt as 'high' | 'low' | 'negative' | 'first' | 'last' | 'markers';
          box.checked = !!g[opt];
          box.disabled = opt === 'markers' && g.kind !== 'line';
        }
      }
    }
    const note = s.noteAt(r, c);
    press('show-note', !!note?.shown);
    for (const [name, on] of [['edit-note', note?.kind === 'note'], ['show-note', note?.kind === 'note'], ['delete-note', !!note]] as const) {
      // (its copies in groups of your own too)
      for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>(`[data-sh="${cssEscape(name)}"]`)) b.disabled = !on;
    }
    // (Edit ▸ Data Tools ▸ Remove Embedded Objects is greyed, saying why, by the can-run table as its menu opens)
    for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="show-all-notes"]')) m.setAttribute('aria-checked', String(this.notes.showAll));
    for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="circle-invalid"]')) m.setAttribute('aria-checked', String(this.view.circleInvalid));
    for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="show-page-breaks"]')) m.setAttribute('aria-checked', String(this.view.showPageBreaks));
    // File > Print: ticks by the page setup in use
    const ps = s.pageSetup;
    const margins = this.page.marginPreset(), scaling = this.page.scalingNow(), paper = ps?.paper ?? defaultPaper(navigator.language);
    const ticks: Record<string, boolean> = {
      'print-gridlines': !!ps?.gridlines, 'print-headings': !!ps?.headings,
      'sheet-portrait': ps?.orientation !== 'landscape', 'sheet-landscape': ps?.orientation === 'landscape',
      'sheet-margins-normal': margins === 'normal', 'sheet-margins-wide': margins === 'wide', 'sheet-margins-narrow': margins === 'narrow',
      'sheet-no-scaling': scaling === 'none', 'sheet-fit-page': scaling === 'page', 'sheet-fit-columns': scaling === 'columns', 'sheet-fit-rows': scaling === 'rows',
    };
    for (const k of Object.keys(SHEET_PAPERS)) ticks[`sheet-paper-${k}`] = k === paper;
    tickMenuItems(document, ticks);
    const fmt = this.ribbon.querySelector<HTMLSelectElement>('#sh-numfmt')!;
    const code = st.numFmt ?? 'General';
    let opt = [...fmt.options].find((o) => o.value === code);
    if (!opt) {
      opt = [...fmt.options].find((o) => o.value === 'custom')!;
      opt.text = describeFormat(code);
    } else fmt.querySelector<HTMLOptionElement>('option[value=custom]')!.text = 'Other…';
    fmt.value = opt.value;
    const size = this.ribbon.querySelector<HTMLInputElement>('#sh-size')!;
    if (document.activeElement !== size) size.value = String(st.size ?? 11);
    const sw = (sel: string, colour: string | undefined, fallback: string) => {
      const el = this.ribbon.querySelector<HTMLElement>(sel);
      if (el) el.style.background = safeColor(colour) ?? fallback;
    };
    sw('[data-sh=text-colour] .sw', st.color, '#000000');
    sw('[data-sh=fill-colour] .sw', st.fill, 'transparent');
    // the Chart tab shows while a chart is picked, and comes to the front when one is first picked
    const chart = this.view.selectedChart;
    const ctab = this.ribbon.querySelector<HTMLButtonElement>('[data-sh-tab=chart]')!;
    if (!chart && ctab.getAttribute('aria-selected') === 'true') this.showRibbonTab('insert');
    ctab.hidden = !chart;
    if (chart && chart.id !== this.chartShown) this.showRibbonTab('chart');
    this.chartShown = chart?.id ?? null;
    // PivotTable Analyze shows while the active cell is in a PivotTable
    const pt = chart ? undefined : this.pivots.here();
    const ptab = this.ribbon.querySelector<HTMLButtonElement>('[data-sh-tab=pivot]');
    if (ptab) {
      if (!pt && ptab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
      ptab.hidden = !pt;
      if (pt && pt.id !== this.pivotShown) this.showRibbonTab('pivot');
      this.pivotShown = pt?.id ?? null;
    }
    // Table Design shows while the active cell is in a table
    const t = chart ? undefined : s.tableAt(r, c);
    const tab = this.ribbon.querySelector<HTMLButtonElement>('[data-sh-tab=table]')!;
    if (!t && tab.getAttribute('aria-selected') === 'true') this.showRibbonTab('home');
    tab.hidden = !t;
    if (t) {
      for (const box of this.ribbon.querySelectorAll<HTMLInputElement>('[data-table-opt]')) box.checked = !!t[box.dataset.tableOpt as keyof TableDef];
      const name = this.ribbon.querySelector<HTMLInputElement>('#sh-table-name')!;
      if (document.activeElement !== name) name.value = t.name;
      this.ribbon.querySelector<HTMLInputElement>('#sh-table-header')!.value = t.custom?.header ?? '#4472c4';
      this.ribbon.querySelector<HTMLInputElement>('#sh-table-band')!.value = t.custom?.band ?? '#d9e1f2';
    }
  }

  /** The panel on the right: what the active cell holds, how its value is worked out, and its format. */
  renderPanel(): void {
    const s = this.view.sheet;
    const wb = this.book;
    const p = this.panel;
    // (the cell it shows, if it does: not one from before a chart, an object or a dashboard)
    const shown = p.dataset.cell;
    delete p.dataset.cell;
    if (!s || !wb) { delete p.dataset.object; p.replaceChildren(); return; }
    if (s.dashboard) {
      delete p.dataset.object;
      const t = this.view.dash.pickedTile;
      if (t?.kind !== 'chart') this.dashUi.bindChart(null);
      // keep the panel while one of its boxes is being typed in
      const key = JSON.stringify([t?.id ?? null, s.dashboard]);
      if (p.contains(document.activeElement) && p.dataset.dash === key) return;
      delete p.dataset.chart;
      p.dataset.dash = key;
      this.panelTitle.textContent = t ? `Dashboard: ${TILE_NAMES[t.kind]}` : 'Dashboard';
      p.replaceChildren(...this.dashUi.panel());
      return;
    }
    delete p.dataset.dash;
    this.dashUi.bindChart(null);
    const chart = this.view.selectedChart;
    if (chart) {
      // (the panel is the chart's now: picking the same picture again builds its own once more)
      delete p.dataset.object;
      // keep the panel while one of its boxes is being typed in
      if (p.contains(document.activeElement) && p.dataset.chart === String(chart.id) && p.dataset.chartKey === JSON.stringify(chart)) return;
      this.panelTitle.textContent = 'Chart';
      p.dataset.chart = String(chart.id);
      p.dataset.chartKey = JSON.stringify(chart);
      p.replaceChildren(...this.charts.panel(chart));
      return;
    }
    delete p.dataset.chart;
    const obj = this.view.selectedObject;
    if (obj) {
      const key = JSON.stringify({ ...obj, src: undefined });
      if (p.dataset.object === key) return;
      p.dataset.object = key;
      this.panelTitle.textContent = obj.kind === 'picture' ? 'Picture' : obj.kind === 'text' ? 'Text Box' : 'Shape';
      p.replaceChildren(...this.objects.panel(obj));
      return;
    }
    delete p.dataset.object;
    const { r, c } = this.view.sel.active;
    this.panelTitle.textContent = cellName(r, c);
    const cell = s.cell(r, c);
    const k = keyOf(r, c);
    const v = s.values.get(k);
    const def = s.defAt(r, c);
    const parts: HTMLElement[] = [];
    const para = (text: string, cls = '') => Object.assign(document.createElement('p'), { textContent: text, className: cls });
    const button = (label: string, fn: () => void, title = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (title) b.title = title;
      b.addEventListener('click', fn);
      return b;
    };
    const rowOfButtons = (...bs: HTMLElement[]) => { const d = document.createElement('div'); d.className = 'cp-buttons'; d.append(...bs); return d; };
    if (cell?.compound) parts.push(...this.compounds.card(cell.compound, r, c));
    const loadedBy = this.queries.here();
    if (loadedBy) {
      parts.push(para(`Loaded by the query ${loadedBy.name}.`, 'cp-note'), rowOfButtons(
        button('Refresh', () => void this.queries.refresh(loadedBy).then((p) => this.host.flash(p ?? `Refreshed ${loadedBy.name}.`, p ? 8000 : 2500)), 'Read its source again and run its steps'),
        button('Edit Query…', () => this.queries.editor(loadedBy, null, false), 'Open the Query Editor on it'),
      ));
    }
    if (cell?.structure) {
      parts.push(para('A drawn structure.'), rowOfButtons(
        button('Change…', () => this.drawStructure(r, c), 'Open the drawing tools on it (or double-click the cell)'),
        button('Insert Property Columns…', () => void this.propertyColumns(), 'Columns of formula, MW, HRMS m/z… calculated for every structure in this column'),
      ));
      parts.push(this.structureTable(cell.structure, c));
    } else if (def) {
      const own = s.isOverride(r, c);
      const shifted = s.effectiveInput(r, c);
      if (own) {
        parts.push(para(`Typed over the calculated value. The column calculates ${defFormula(s, r, c)}.`, 'cp-note'), rowOfButtons(button('Reset to Calculated', () => this.resetCalculated())));
      } else {
        const calculated = para(`Calculated by the column: ${shifted}`);
        addInfo(calculated, 'Type in the cell to put a custom value instead.');
        parts.push(calculated);
      }
      parts.push(rowOfButtons(button('Change the Column\'s Formula…', () => void this.editColumnFormula(c))));
    } else if (cell?.input?.startsWith('=')) {
      parts.push(para('A formula:'), Object.assign(document.createElement('code'), { textContent: cell.input, className: 'cp-formula' }));
    } else if (cell?.input) {
      parts.push(para(typeof v === 'number' ? 'A number.' : typeof v === 'boolean' ? 'TRUE or FALSE.' : 'Text.'));
    } else {
      parts.push(para('Empty. Type, paste, or draw a structure here (Chemistry ▸ Structure).', 'muted'));
    }
    if (isError(v)) {
      const f = s.formulas.get(k);
      const problem = f ? wb.formulaProblem(f) : null;
      const e = v as CellError;
      parts.push(para(`${e.code === '#BUSY!' ? 'Calculating…' : `${e.code}: ${problem ?? e.detail}`}`, e.code === '#BUSY!' ? 'muted' : 'cp-error'));
    } else if (v !== undefined && v !== null && (cell?.input?.startsWith('=') || def)) {
      parts.push(para(`Value: ${plainText(v)}`, 'cp-value'));
    }
    // a note or comment, and a data validation rule: a line each, only where there is one
    const note = s.noteAt(r, c);
    if (note) {
      const replies = note.replies?.length ? ` (${note.replies.length} ${note.replies.length === 1 ? 'reply' : 'replies'})` : '';
      const line = para(`${note.kind === 'comment' ? 'Comment' : 'Note'}${note.author ? ` by ${note.author}` : ''}${replies}${note.done ? ', resolved' : ''}: ${note.text}`, 'cp-note-line');
      parts.push(line, rowOfButtons(button(note.kind === 'comment' ? 'Open' : 'Edit', () => this.notes.edit(), 'Show its card beside the cell'), button('Delete', () => this.notes.remove())));
    }
    const rule = s.validationAt(r, c);
    if (rule) {
      parts.push(para(`${KIND_NAMES[rule.kind]} rule: takes ${describeValidation(rule)}.`, 'muted small'), rowOfButtons(button('Data Validation…', () => this.validation.dialog())));
    }
    // the number format: always editable here (Ctrl+1)
    const st = s.styleAt(r, c);
    const fmtRow = document.createElement('label');
    fmtRow.className = 'cp-row';
    const fmt = document.createElement('input');
    fmt.className = 'cp-format';
    fmt.defaultValue = fmt.value = st?.numFmt ?? 'General';
    fmt.spellcheck = false;
    fmt.title = 'An Excel number format: 0.00, 0.0%, 0.00E+00, #,##0, or a number with a unit such as 0.0" mg/mL" (General for none)';
    // (for the cells selected when it was built: a click on another cell may select that one before the box hears it was left)
    const areas = this.view.areas();
    let was = fmt.value;
    const apply = () => {
      was = fmt.value;
      const code = fmt.value.trim();
      this.editSheet(s, 'Number Format', (sh) => { for (const a of areas) sh.patchStyle(growToMerges(sh, a), { numFmt: !code || /^general$/i.test(code) ? undefined : code }); });
    };
    fmt.addEventListener('change', () => { if (fmt.value !== was) apply(); });
    fmt.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); this.view.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); fmt.value = was; this.view.focus(); }
    });
    fmtRow.append(Object.assign(document.createElement('span'), { textContent: 'Format' }), fmt);
    parts.push(fmtRow, para(describeFormat(st?.numFmt), 'muted small'));
    // (Tab from the Format box puts the format in and goes to the next control: that one keeps the focus)
    const controls = () => [...p.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]')];
    // (found again by what it is, as answers that come in put more buttons above it)
    const same = (x: HTMLElement) => `${x.tagName} ${x.className} ${x.textContent} ${x.title}`;
    const old = shown === String(k) ? controls() : [], at = old.indexOf(document.activeElement as HTMLElement);
    // (what is being typed in the Format box stays in it: put in when the box is left, as before)
    const typing = document.activeElement;
    if (at >= 0 && typing instanceof HTMLInputElement && typing.className === 'cp-format' && typing.value !== typing.defaultValue) {
      const { value, selectionStart, selectionEnd } = typing;
      fmt.value = value;
      fmt.setSelectionRange(selectionStart, selectionEnd);
      fmt.addEventListener('blur', () => { if (fmt.isConnected && !this.panelBuilding && fmt.value !== was) apply(); });
    }
    const kind = at >= 0 ? same(old[at]) : '', nth = at >= 0 ? old.slice(0, at).filter((x) => same(x) === kind).length : 0;
    p.dataset.cell = String(k);
    this.panelBuilding = true;
    p.replaceChildren(...parts);
    this.panelBuilding = false;
    if (at >= 0) (controls().filter((x) => same(x) === kind)[nth] ?? controls()[at])?.focus({ preventScroll: true });
  }

  /** A structure's properties, each with a button to add it as a column. */
  private structureTable(st: Structure, col: number): HTMLElement {
    const box = document.createElement('div');
    // (the drawing style of the workbook showing, which the structure is in, given rather than left to the engine's guess)
    const got = this.chem.structure(st, this.book?.drawingStyle);
    if (isError(got)) {
      box.append(Object.assign(document.createElement('p'), { textContent: (got as CellError).code === '#BUSY!' ? 'Calculating its properties…' : (got as CellError).detail, className: 'muted' }));
      return box;
    }
    const m = got as MolProps;
    const table = document.createElement('table');
    table.className = 'cp-props';
    const add = (name: string, value: string, adduct?: string, why?: string) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.textContent = name === 'HRMS' ? `${adduct} m/z` : PROPERTIES[name].label;
      const td = document.createElement('td');
      td.textContent = value;
      const act = document.createElement('td');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cp-add';
      b.textContent = '+';
      b.title = `Add a column of ${th.textContent} for every structure in column ${colName(col)}`;
      b.setAttribute('aria-label', b.title);
      b.addEventListener('click', () => void this.propertyColumns({ col, props: [{ name, adduct }] }));
      act.append(b);
      // (the reason a value is missing, as the column's #N/A gives it, in an "i": UI rule 2)
      if (why) th.append(infoIcon(why));
      tr.append(th, td, act);
      table.append(tr);
    };
    const num = (x: number, d: number) => x.toFixed(d);
    if (hasWildcard(m)) {
      // (the reason is in an "i", not a line of its own: UI rule 2)
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      th.append('Formula and mass', infoIcon('This structure has a wildcard atom (*), so its formula, molecular weight, exact mass and HRMS m/z are not calculated.'));
      tr.append(th, Object.assign(document.createElement('td'), { textContent: '—' }), document.createElement('td'));
      table.append(tr);
    } else {
      add('FORMULA', m.formula);
      add('MW', num(m.mw, 2));
      add('EXACTMASS', num(m.exact, 4));
      for (const a of ['[M+H]+', '[M+Na]+']) {
        const mz = propertyValue('HRMS', m, [a]);
        if (typeof mz === 'number') add('HRMS', num(mz, 4), a);
      }
    }
    // (a salt or a mixture has no logP or logS: the row says why, as the column's #N/A does)
    const estimate = (name: 'CLOGP' | 'LOGS') => {
      const v = propertyValue(name, m);
      if (typeof v === 'number') add(name, num(v, 2));
      else add(name, '—', undefined, isError(v) ? (v as CellError).detail : undefined);
    };
    estimate('CLOGP');
    add('TPSA', num(m.tpsa, 1));
    add('HBD', String(m.hbd));
    add('HBA', String(m.hba));
    add('ROTB', String(m.rotb));
    estimate('LOGS');
    if (m.pka != null) add('PKA', num(m.pka, 1));
    if (m.pkaH != null) add('PKAH', num(m.pkaH, 1));
    if (m.bp != null) add('BP', num(m.bp - 273.15, 0));
    if (m.mp != null) add('MP', num(m.mp - 273.15, 0));
    add('SMILES', m.smiles);
    add('INCHIKEY', m.inchikey);
    box.append(table);
    return box;
  }
}

/**
 * Is a cell in the rows a property column works out (from its first to the last row of data, as Draw Structure has it)?
 * The cell's own text doesn't count: text just typed below the table would make the table reach down to it.
 */
function inPropertyRows(s: Sheet, r: number, c: number): boolean {
  const d = s.colDefs.get(c);
  return !!d && r >= d.firstRow && r <= lastRowBesides(s, { r1: r, c1: c, r2: r, c2: c });
}

/** The last row of data (Sheet.lastDataRow) without what the cells of R in property columns hold, but for the rows a paste passed over (`skip`). */
function lastRowBesides(s: Sheet, R: Range, skip: (row: number) => boolean = () => false): number {
  let last = -1;
  for (const [k, x] of s.cells) {
    const row = rowOf(k), col = colOf(k);
    if (row <= last || !(x.structure || x.input)) continue;
    const d = s.colDefs.get(col);
    if (d && row >= R.r1 && row <= R.r2 && col >= R.c1 && col <= R.c2 && !skip(row)) continue;
    if (x.structure || !d || row < d.firstRow || s.isOverride(row, col)) last = row;
  }
  return last;
}

/** The formula a property column gives a row (for the panel). */
function defFormula(s: Sheet, r: number, c: number): string {
  const d = s.colDefs.get(c)!;
  return shiftFormula(d.formula, r - d.firstRow, 0);
}

/** The place of the first number of a list in order that is `from` or more (the list's length when none is). */
function firstFrom(list: number[], from: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < from) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** A result still being worked out. */
const isBusy = (v: Value | undefined): boolean => isError(v) && (v as CellError).code === '#BUSY!';

/** Whether a cell of the block still waits for its result. */
function busyIn(s: Sheet, R: Range): boolean {
  for (let r = R.r1, end = Math.min(R.r2, Math.max(s.lastRow, s.lastDataRow)); r <= end; r++) for (let c = R.c1; c <= R.c2; c++) if (isBusy(s.values.get(keyOf(r, c)))) return true;
  return false;
}

/** What to keep as a cell's typing for a text value, so it is read back as the same text (a leading ' where it would be a number, a formula or a yes/no value). */
function textInput(t: string): string {
  if (!t) return t;
  const v = valueInput(t);
  return v.startsWith("'") || !/^[=+\-@]/.test(t) ? v : `'${t}`;
}

/** A value as plain text (numbers in full). */
function plainText(v: Value): string {
  return typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v === null ? '' : String(v);
}

// (the end's line breaks taken off in one pass: an end-anchored pattern retries from each one of a long run)
const normalizeEol = (t: string) => trimEndNewlines(t.replace(/\r\n/g, '\n'));

/** Each open workbook's id on the clipboard, made when it is first copied from (never saved: it lasts while the program runs). */
const clipBooks = new WeakMap<Workbook, string>();
let clipBookCount = 0;
function clipBookId(wb: Workbook): string {
  let id = clipBooks.get(wb);
  if (!id) clipBooks.set(wb, (id = `${Date.now().toString(36)}-${(++clipBookCount).toString(36)}`));
  return id;
}

/** Prints of workbooks' rich values (pictures placed in cells), each worked out once. */
const richPrints = new WeakMap<object, string>();
/**
 * A print of a workbook's rich values: the same for the same file opened again, in another window or after the program
 * was closed, where a cell's pointer means the same picture. Undefined for a workbook with none.
 */
function richPrint(wb: Workbook): string | undefined {
  const rich = wb.excel?.richValues;
  if (!rich) return undefined;
  let print = richPrints.get(rich);
  if (print === undefined) {
    // (each part's text gone through on its own, not all of them put together: many big pictures would make a text too
    // long to hold, and the copy would fail)
    let h1 = 0x811c9dc5, h2 = 0x01000193, n = 0;
    const take = (c: number) => { n++; h1 = Math.imul(h1 ^ c, 0x01000193); h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 13); };
    const add = (v: unknown): void => {
      if (v && typeof v === 'object') {
        // (names and values in turn, and where each object ends)
        for (const [k, x] of Object.entries(v)) if (x !== undefined) { add(k); add(x); }
        take(1);
        return;
      }
      const text = String(v);
      for (let i = 0; i < text.length; i++) take(text.charCodeAt(i));
      take(0);
    };
    // (two 32-bit FNV-1a runs, as attached.ts's; none to be had, and the cells are copied without their pictures)
    try { add(rich); print = `${n}.${(h1 >>> 0).toString(36)}.${(h2 >>> 0).toString(36)}`; } catch { print = ''; }
    richPrints.set(rich, print);
  }
  return print || undefined;
}

/** A copied block with the merged cells and rules of its cells (not in the text on the clipboard, which another program can write). */
function keepExtras(block: CellBlock, s: Sheet, R: Range, full?: Range): CellBlock {
  return Object.defineProperty(block, 'extras', { value: blockExtras(s, R, full), enumerable: false });
}

const VALUES_UNDER = 'Some merged cells now cover other values, which formulas still count, as in Excel. Unmerge them (Home ▸ Merge) to see the values.';
const TOO_MANY_PIECES = 'The merged cells or rules were not pasted, because they would be in too many pieces. Those already there stay.';

/** Our own clipboard copy of some cells, as text: the cells, the id of the workbook they came from, (for cells with pictures placed in them) its print, and the places of a property column's cells. */
export function ownClipText(block: CellBlock, wb: Workbook): string {
  const rich = wb.excel?.richValues && block.cells.some((row) => row.some((c) => c?.rich)) ? richPrint(wb) : undefined;
  // (which cells had their property column's formula, not one of their own: by row and column)
  const column = block.cells.flatMap((row, i) => row.flatMap((c, j) => (isFromColumn(c) ? [[i, j]] : [])));
  return JSON.stringify({ kind: OWN_KIND, version: 1, block, book: clipBookId(wb), ...(rich ? { rich } : {}), ...(column.length ? { column } : {}) });
}

/**
 * Cells read back from our own clipboard copy (structures get ids of their own). Copied from the workbook pasted into
 * (`book`, the id ownClipText wrote, or `rich`, its print: the same file opened in another window or after a restart),
 * they are known as its own again (CellBlock.from), so a picture placed in a cell is pasted with it, as from a copy
 * that never left the program.
 */
export function reviveBlock(b: CellBlock, book?: unknown, into?: Workbook | null, rich?: unknown): CellBlock {
  // (another program can write to the clipboard under this name: cells that aren't laid out as ours are not taken)
  const count = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 1;
  if (!count(b.rows) || !count(b.cols) || b.cells.length > b.rows || b.cells.some((row) => !Array.isArray(row) || row.length > b.cols)) throw new Error('not cells copied here');
  const out: CellBlock = {
    ...b,
    cells: b.cells.map((row) => row.map((c) => {
      if (!c || typeof c !== 'object') return undefined;
      // (a structure only when every object in it is sound, as a drawing pasted is checked)
      const drawn = c.structure ? soundContents(c.structure.contents) : null;
      const out = { ...c, structure: drawn ? makeStructure(drawn, c.structure!.source) : undefined };
      if (out.input !== undefined && typeof out.input !== 'string') delete out.input;
      // (a rich value's pointer only as a whole number from 1, and its input only as text)
      const rich = c.rich as { vm?: unknown; input?: unknown } | undefined;
      if (rich !== undefined && !(rich && typeof rich === 'object' && Number.isInteger(rich.vm) && (rich.vm as number) >= 1 && (rich.input === undefined || typeof rich.input === 'string'))) delete out.rich;
      return out;
    })),
  };
  // (JSON keeps an empty place as null: undefined again, as in a block that never left the program)
  const empty = <T,>(grid: (T | null | undefined)[][] | undefined) => grid?.map((row) => row.map((x) => x ?? undefined));
  if (b.shown) out.shown = empty(b.shown);
  if (b.notes) out.notes = empty(b.notes);
  if (into && ((typeof book === 'string' && clipBooks.get(into) === book) || (typeof rich === 'string' && richPrint(into) === rich))) Object.defineProperty(out, 'from', { value: into, enumerable: false });
  return out;
}

/** A PivotTable's [name, action, enabled?] items as right-click menu items (a name ending ▸ opens a menu of its own). */
function fromTuples(items: ([string, () => void, boolean?] | null)[]): MenuItem[] {
  return items.map((it): MenuItem => {
    if (!it) return null;
    const sub = it[0].endsWith(' ▸');
    return { label: sub ? it[0].slice(0, -2) : it[0], run: () => it[1](), disabled: it[2] === false, ...(sub ? { opens: true } : {}) };
  });
}

/** What reading a column of names or SMILES said: each note with the cells it is about (none when one cell was read). */
type CellNotes = Map<string, string[]>;
/** The most different notes one message gives, and the most cells it names for each: a long column's would fill the window. */
const NOTES_SHOWN = 3, NOTE_CELLS_SHOWN = 4;

/** A cell's reading's notes kept once each in `said`, with its `cell`, and its atom lists and query bonds added to `query` (said once, added up, by notesOf). */
function noteInto(said: CellNotes, query: QueryCounts, res: { notes: string[]; query?: { counts: QueryCounts; note: string } }, cell: string | null): void {
  for (const n of new Set(res.notes)) {
    if (n === res.query?.note) continue;
    const cells = said.get(n) ?? [];
    if (cell) cells.push(cell);
    said.set(n, cells);
  }
  if (res.query) addQueryCounts(query, res.query.counts);
}

/** What a column's readings said: each note once, after the cells it is about, then the atom lists and query bonds of all the cells. */
function notesOf(said: CellNotes, query: QueryCounts): string[] {
  const out = [...said].slice(0, NOTES_SHOWN).map(([note, cells]) => {
    const more = cells.length - NOTE_CELLS_SHOWN;
    return cells.length ? `${cells.slice(0, NOTE_CELLS_SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}: ${note}` : note;
  });
  const left = said.size - NOTES_SHOWN;
  if (left > 0) out.push(`${left} more note${left === 1 ? ' is' : 's are'} not shown.`);
  const q = queryNoteText(query);
  return q ? [...out, q] : out;
}
