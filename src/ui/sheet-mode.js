// Sheet mode: the grid with Excel's ribbon, formula bar and keys, plus chemistry. A structure
// can be drawn or pasted into any cell; property columns work out formula, MW, HRMS m/z and the
// rest from the structures beside them; tables sort and filter by any column, by a property or
// by a part of a structure drawn as a query. The panel on the right shows what the selected
// cell holds and how its value was worked out.
import { cssEscape, tickMenuItems } from './escape';
import { clipboardChemistryText } from '../chem/text-molfile';
import { dismissPopupMenu } from './popup-menu';
import { paletteRows } from './palette-ui';
import { SheetView, popupMenu, selectionName, CELL_SIZE, MAX_BLOCK_CELLS } from './sheet-view';
import { ACTUAL_ICON, statusZoom } from './status-zoom';
import { showContextMenu } from './context-menu';
import { makeStructure, growToMerges, moveFits, filterConditionError, copyRange, valueInput } from '../sheet/workbook';
import { MAX_ROWS, MAX_COLS, fitsOnSheet, colName, colIndex, cellName, parseRange, parseCellRef, keyOf, rowOf, colOf, inRange, rangesOverlap, SHIFT_OFF_SHEET } from '../sheet/refs';
import { showsChem } from '../sheet/cell-text';
import { cellTextHtml } from '../sheet/cell-html';
import { canHoldRuns, looksOf, runsFrom, runsOf, typedText } from '../sheet/rich-text';
import { chargeDigitEdits, chargeNote } from '../text/charge-digits';
import { fillReagentTable } from '../sheet/reagents';
import { unitPrefs } from '../sheet/template-units';
import { smilesCandidate, smilesPrefs } from '../sheet/smiles-cells';
import { shiftFormula } from '../sheet/formula';
import { MAX_CELLS, cutShort, deleteCount, lastLine, usedPart } from './sheet-lines';
import { PROPERTIES, propertyValue } from '../sheet/properties';
import { FORMATS, changeDecimals, describeFormat } from '../sheet/numfmt';
import { UNITS, unitFormat } from '../sheet/units';
import { isError, ChemistryEngineError, maxOf } from '../sheet/values';
import { anyElement, holdsCompound, isotopeCell, listedPeaks, noAtoms, readsAsFormula } from '../sheet/isotopes';
import { isotopeTable, ISOTOPE_CHARTS } from '../sheet/isotope-table';
import { COMMON_ADDUCTS } from '../chem/hrms';
import { hasWildcard } from '../chem/formula';
import { parsePasted, toDelimited } from '../sheet/csv';
import { isBlankDrawing, shownStructure, structurePrint } from '../sheet/structure-doc';
import { StructurePictures } from './structure-pictures';
import { askProperties } from './property-dialog';
import { attachRefs, refAtoms, refLabel, refMarks } from '../sheet/hammett-refs';
import { ask } from './ask';
import { addInfo, infoIcon } from './info-tip';
import { SheetFormatting } from './sheet-format-ui';
import { ChartGallery } from './chart-gallery';
import { SheetCharts } from './sheet-chart-ui';
import { DASH_CHART_KINDS } from './dashboard-ui';
import { SheetNotes } from './sheet-notes-ui';
import { SheetValidation } from './sheet-validation-ui';
import { SheetData } from './sheet-data-ui';
import { pickBlock } from '../sheet/block-pick';
import { tableNames } from '../sheet/query-sheet';
import { nameProblem } from '../sheet/names';
import { cellMarks } from '../sheet/print-marks';
import { pasteSpecial, goToSpecial } from '../sheet/data-tools';
import { SheetFormulas } from './sheet-formulas-ui';
import { SheetAnalysis } from './sheet-analysis-ui';
import { SheetPivots } from './sheet-pivot-ui';
import { SheetQueries } from './sheet-query-ui';
import { SheetCompounds } from './sheet-compound-ui';
import { CATEGORIES } from '../sheet/fn-help';
import { askLink, followLink, linkMenuLines } from './links-ui';
import { LINK_COLOUR, cellLink, cellOfLink, describeLink } from '../links';
import { describeValidation, KIND_NAMES } from '../sheet/validation';
import { DashboardUi } from './dashboard-ui';
import { printSheet, pagesPrinted, cropSheetPictures, objectsPrinted, onPrintedPage } from './sheet-print';
import { SheetObjects } from './sheet-objects-ui';
import { askAltText } from './accessibility-pane';
import { SheetPage } from './sheet-page-ui';
import { TILE_NAMES } from '../sheet/dashboard';
import { addQueryCounts, queryNoteText } from '../io/chem-formats';
import { ACS_1996 } from '../style';
import { paintCells } from '../format-painter';
import { cellFavoriteLook, favoriteCellLook } from '../favorites';
import { objectLook } from '../sheet/sheet-objects';
import { isSheetInk, recolorSheetInk, sheetInkLine, sheetInkLook, sheetInkOf, turnedInk } from '../sheet/sheet-ink';
import { PageInk } from './page-ink';
import { SheetLook, themeColourGrid } from './sheet-look-ui';
import { SheetOutline } from './sheet-outline-ui';
import { SheetSparklines } from './sheet-sparkline-ui';
import { SheetViews, formulaBarPrefs } from './sheet-views-ui';
import { themeOf } from '../sheet/themes';
import { cssFamily, safeColor } from '../render/css-string';
import { SHEET_PAPERS } from '../sheet/page-setup';
import { defaultPaper } from '../print-layout';
import { paintCanRun } from './can-run';
import { SheetCanRun, SHEET_REASONS, structureColumns, CAN_RUN_CHECKS } from '../sheet/can-run';
import { NOTHING_TO_COPY } from '../editor/can-run';
import { typedSize, installFontGroups } from './font-group';
import { stepSize } from '../text/format';
import { askStructureFromName } from './structure-from-name';
import { COPY_MARK } from '../io/table-clip';
import { trimEndNewlines } from '../text/space-runs';
/** The most SMILES strings drawn from one paste. */
const PASTED_SMILES_MAX = 500;
/** The most values a filter's list shows (the others are still counted in what it lets through). */
const FILTER_LIST_MAX = 1000;
/** The header of each Hammett column (σm and σp show their m and p as italic subscripts). */
const HAMMETT_HEADS = { group: 'Group', sigma: 'σ', F: 'F', R: 'R', sm: 'σm', sp: 'σp' };
const OWN_KIND = 'chem-illustrator-cells';
let copyCount = 0;
const n2 = (x) => Math.round(x * 100) / 100;
/** Standard text and fill colours (Office's theme row and standard colours, close enough for science). */
const COLOURS = ['#000000', '#7f7f7f', '#c00000', '#ff0000', '#ffc000', '#ffff00', '#92d050', '#00b050', '#00b0f0', '#0070c0', '#002060', '#7030a0',
    '#ffffff', '#d9d9d9', '#f2dcdb', '#fde9d9', '#fff2cc', '#ffffcc', '#ebf1de', '#e2efda', '#ddebf7', '#dce6f1', '#d9e1f2', '#e4dfec'];
export class SheetMode {
    host;
    view;
    chem;
    pictures;
    tab = null;
    nameBox;
    bar;
    panel;
    panelTitle;
    ribbon;
    panelQueued = false;
    /** Conditional formatting and tables. */
    formatting;
    /** Charts on the sheets. */
    charts;
    /** Insert > All Charts: every kind drawn from the selection. */
    chartGallery;
    /** Dashboard sheets: adding tiles, their menus and settings. */
    dashUi;
    /** Notes and comments on cells. */
    notes;
    /** Data validation: the window, drop-downs and alerts. */
    validation;
    /** Find and Replace, Go To Special, Series, Paste Special, Text to Columns, Remove Duplicates, Flash Fill, Sort, Advanced Filter, Freeze Panes and Split. */
    data;
    /** Pictures, shapes and text boxes over the cells. */
    objects;
    /** The Page Layout tab: page setup, print area, breaks, headers and footers. */
    page;
    /** The Formulas tab: Insert Function and the defined names. */
    formulas;
    analysis;
    pivots;
    /** Data > Get Data: queries and the Query Editor. */
    queries;
    /** Data > Data Types > Compound. */
    compounds;
    /** Fonts, orientation, indents, cell styles and themes. */
    look;
    /** Group, Ungroup, Subtotal and the outline's buttons. */
    outline;
    sparks;
    /** Normal, Page Layout and Page Break Preview; gridlines, headings, the formula bar; Custom Views. */
    views;
    /** The sparkline group the Sparkline tab was last brought forward for. */
    sparkShown = null;
    /** The chart the panel and Chart tab showed last (the tab opens when a chart is first picked). */
    chartShown = null;
    /** The PivotTable the ribbon last brought its tab forward for. */
    pivotShown = null;
    /** The dashboard sheet the ribbon was last set up for. */
    dashShown = null;
    /** The last cells copied here: pasting the same text back uses these (formulas, structures and formats kept). */
    clip = null;
    /** Why commands cannot run here, the costly answers kept until the sheet or selection changes. */
    canRun = new SheetCanRun();
    constructor(host, chem) {
        this.host = host;
        // the shared Font group in the ribbon (done once for the page; main.ts usually has already)
        installFontGroups();
        this.chem = chem;
        this.pictures = new StructurePictures(() => this.book?.drawingStyle);
        const $ = (s) => document.querySelector(s);
        this.nameBox = $('#sh-name');
        this.bar = $('#sh-formula');
        this.panel = $('#cell-body');
        this.panelTitle = $('#cell-name');
        this.ribbon = $('#sheet-ribbon');
        // the pointer resting on a ribbon button: a check that needs the whole table is made now (G5-28)
        this.ribbon.addEventListener('pointerover', (e) => {
            const b = e.target.closest('button[data-sh]');
            if (b?.dataset.sh === 'property-column')
                paintCanRun([b], 'sh', (n) => this.cannotRun(n));
        });
        this.view = new SheetView($('#sheet-host'), {
            structureBox: (s) => this.pictures.box(s),
            structureBitmap: (s, scale) => this.pictures.bitmap(s, Math.abs(scale), scale < 0),
            editStructure: (r, c) => this.drawStructure(r, c),
            key: (e) => this.outlineKey(e) || this.host.key(e),
            headerFooter: () => void this.page.headerFooter(),
            f3: (e) => this.f3(e),
            changed: () => this.selectionChanged(),
            contextMenu: (x, y, where) => (where === 'chart' ? this.charts.contextMenu(x, y) : where === 'tile' ? this.dashUi.contextMenu(x, y) : where === 'object' ? this.objects.contextMenu(x, y) : this.contextMenu(x, y, where)),
            editObject: (id) => {
                const o = this.view.sheet?.objects.find((x) => x.id === id);
                if (o?.kind === 'picture' || o?.shape === 'line' || o?.shape === 'arrow')
                    void this.objects.format(o);
                else
                    this.objects.editText(id);
            },
            typeInObject: (id, key) => { const o = this.view.sheet?.objects.find((x) => x.id === id); return !!o && this.objects.typeInto(o, key); },
            editChart: () => { this.showRibbonTab('chart'); this.renderPanel(); this.charts.focusPanel(); },
            openTile: (t) => {
                if (t.kind === 'chart') {
                    this.dashUi.bindChart(t.id);
                    this.showRibbonTab('chart');
                }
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
            typed: (r, c, text) => void this.typedStructure(r, c, text),
            cancelCopy: (cutOnly) => { if (!cutOnly || this.clip?.cut)
                this.clip = null; },
        });
        chem.onAnswers = () => {
            const wb = this.book;
            if (!wb)
                return;
            wb.recalc();
            this.view.refresh();
            this.schedulePanel();
        };
        this.formatting = new SheetFormatting({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
        });
        this.charts = new SheetCharts({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
        });
        this.chartGallery = new ChartGallery(() => this.view, (k) => this.run(`chart-${k}`), (p) => {
            if (this.view.sheet?.dashboard) {
                this.host.flash('Insert a chart template on a sheet: a dashboard shows charts of data kept on a sheet.', 5000);
                return;
            }
            this.charts.insertPreset(p);
        });
        this.notes = new SheetNotes({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
            askName: () => this.host.askName(),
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
        });
        this.objects = new SheetObjects({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
            pickPicture: () => this.host.pickPicture?.() ?? Promise.resolve(null),
        });
        this.page = new SheetPage({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
        });
        this.formulas = new SheetFormulas({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
        });
        this.analysis = new SheetAnalysis({
            view: this.view,
            edit: (label, fn) => this.edit(label, fn),
            flash: (m, ms) => this.host.flash(m, ms),
        });
        this.pivots = new SheetPivots({ view: this.view, flash: (m, ms) => this.host.flash(m, ms) });
        this.queries = new SheetQueries({ view: this.view, flash: (m, ms) => this.host.flash(m, ms) });
        this.compounds = new SheetCompounds({ view: this.view, flash: (m, ms) => this.host.flash(m, ms), edit: (label, fn) => this.edit(label, fn), editSheet: (s, label, fn) => this.editSheet(s, label, fn) });
        const basic = { view: this.view, edit: (label, fn) => this.edit(label, fn), flash: (m, ms) => this.host.flash(m, ms) };
        this.look = new SheetLook(basic);
        this.outline = new SheetOutline({ ...basic, edit: (label, fn, after) => this.edit(label, fn, after), table: (at) => (this.view.sheet ? this.tableAt(at) : null) });
        this.sparks = new SheetSparklines(basic);
        this.views = new SheetViews({ ...basic, formulaBar: () => { this.showFormulaBar(); this.showRibbonState(); } });
        this.dashUi = new DashboardUi({ view: this.view, charts: this.charts, flash: (m, ms) => this.host.flash(m, ms) });
        this.wireFormulaBar();
        this.wireRibbon();
        if (this.host.ink)
            this.pageInk = this.inkOn(this.host.ink);
    }
    /** The Draw tab's tools on the cells. */
    pageInk = null;
    /** Whether the sheet can be drawn on (a dashboard is made of tiles). */
    canInk() { return !!this.view.sheet && !this.view.sheet.dashboard; }
    inkOn(pens) {
        const v = this.view, PT = 0.75;
        // (a line is measured in the pane it starts in, frozen or scrolled, all the way)
        let pane;
        const inks = (ids, label, change) => {
            const which = new Set(ids);
            v.setObjects(label, (list) => list.flatMap((o) => { if (!which.has(o.id) || !isSheetInk(o))
                return [o]; const got = change(o); return got ? [got] : []; }));
        };
        const at = (x, y) => v.anchorAt(x * v.zoom, y * v.zoom);
        return new PageInk({
            el: v.scroller,
            ready: () => this.canInk(),
            page: () => v.sheet,
            waiting: () => !!v.painter,
            begin: (x, y, tool) => { v.commitEdit(); v.pickObject(null); v.focus(); pane = tool === 'eraser' ? undefined : v.paneCell(x, y); },
            on: (x, y) => v.onCells(x, y) && v.objectPane(x, y) !== null,
            pane: (x, y) => v.objectPane(x, y),
            toPage: (x, y) => { const p = v.sheetPoint(x, y, pane); return { x: p.x * PT, y: p.y * PT }; },
            toClient: (p) => v.windowPoint(p.x / PT, p.y / PT),
            scale: () => v.zoom / PT,
            lines: () => (v.sheet?.objects ?? []).filter(isSheetInk).map((o) => { const p = v.placeOf(o); return { id: o.id, width: sheetInkLine(o).width, pts: turnedInk(o).map((q) => ({ x: q.x + p.x * PT, y: q.y + p.y * PT })) }; }),
            add: (s, pasted) => {
                const got = s.flatMap((x) => sheetInkOf(x, at) ?? []);
                if (got.length)
                    v.setObjects(pasted ? 'Paste Ink' : s[0].tool === 'highlighter' ? 'Highlighter' : 'Pen', (list) => [...list, ...got]);
                return got.map((o) => o.id);
            },
            remove: (ids) => inks(ids, 'Erase Ink', () => null),
            move: (ids, dx, dy) => inks(ids, 'Move', (o) => ({ ...o, at: v.anchorMoved(o, dx / PT, dy / PT) })),
            recolor: (ids, patch) => inks(ids, patch.color ? 'Ink Color' : patch.width ? 'Ink Thickness' : 'Ink Transparency', (o) => recolorSheetInk(o, patch, (dx, dy) => v.anchorMoved(o, dx, dy))),
            lookOf: (id) => { const o = v.sheet?.objects.find((x) => x.id === id); return isSheetInk(o) ? sheetInkLook(o) : null; },
            preview: (p) => { if (!p)
                pane = undefined; v.inkPreview = p; v.render(); },
            zoom: (k) => v.setZoom(v.zoom * k),
        }, pens);
    }
    /** The Draw tab's tool changed. */
    inkTool() { this.pageInk?.refresh(); }
    get book() {
        return this.tab?.book ?? null;
    }
    // ---------------------------------------------------------------- showing a tab
    /** A sheet tab came to the front (or null: another kind of tab). */
    show(tab) {
        if (this.tab && this.tab !== tab)
            this.leave();
        // a PivotTable's Fields window belongs to the sheet it was opened on
        if (!tab?.book)
            this.pivots.hideFields();
        if (this.tab !== tab)
            this.pageInk?.clear();
        this.tab = tab;
        const wb = tab?.book ?? null;
        if (wb) {
            wb.chem = this.chem;
            wb.onChange = () => {
                this.view.refresh();
                this.pageInk?.update();
                this.host.changed();
                this.schedulePanel();
            };
            wb.recalc();
        }
        this.view.show(wb, tab?.sheetState ?? null);
        if (wb) {
            this.selectionChanged();
            requestAnimationFrame(() => this.view.focus());
        }
    }
    /** The workbook's drawing style changed: draw its structures again. */
    styleChanged() {
        this.pictures.clear();
        this.view.refresh();
    }
    /** A cell or formula bar value still being typed goes into the cell (before a save, or closing). */
    commitTyping() {
        if (this.tab?.book)
            this.view.commitEdit();
    }
    /** Whether typing is still held out of its cell by a data validation alert. */
    typingHeld() {
        return !!this.tab?.book && this.view.typingHeld;
    }
    /** Before another tab shows: finish typing and keep the selection and scroll. */
    leave() {
        const t = this.tab;
        if (!t?.book)
            return;
        this.view.commitEdit();
        t.sheetState = this.view.state();
        t.book.onChange = () => { };
    }
    focus() {
        this.view.focus();
    }
    // ---------------------------------------------------------------- formula bar and name box
    wireFormulaBar() {
        const bar = this.bar;
        bar.addEventListener('focus', () => {
            const s = this.view.sheet;
            if (!s)
                return;
            const { r, c } = this.view.sel.active;
            if (s.cell(r, c)?.structure) {
                bar.blur();
                this.host.flash('This cell holds a structure: double-click it to change the drawing.');
                return;
            }
            // the greyed formula of a spilled cell belongs to its first cell: typing here puts in a new value
            if (bar.classList.contains('spilled')) {
                bar.value = '';
                bar.classList.remove('spilled');
            }
            this.view.beginFromBar();
        });
        bar.addEventListener('input', () => {
            this.view.setTyping(bar.value, bar.selectionStart ?? bar.value.length, bar.selectionEnd ?? bar.value.length);
            this.fitBar();
        });
        const syncBarSel = () => {
            if (this.view.editing)
                this.view.setTypingSelection(bar.selectionStart ?? bar.value.length, bar.selectionEnd ?? bar.value.length);
        };
        bar.addEventListener('mouseup', syncBarSel);
        bar.addEventListener('keyup', syncBarSel);
        bar.addEventListener('select', syncBarSel);
        bar.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && e.altKey) {
                e.preventDefault();
                const p = bar.selectionStart ?? bar.value.length;
                bar.value = bar.value.slice(0, p) + '\n' + bar.value.slice(bar.selectionEnd ?? p);
                bar.setSelectionRange(p + 1, p + 1);
                this.view.setTyping(bar.value, p + 1, p + 1);
                this.fitBar();
                return;
            }
            if (e.key === 'Enter') {
                e.preventDefault();
                this.view.commitEdit(e.ctrlKey ? 0 : e.shiftKey ? -1 : 1, 0, e.ctrlKey || e.metaKey);
                return;
            }
            if (e.key === 'Tab') {
                e.preventDefault();
                this.view.commitEdit(0, e.shiftKey ? -1 : 1);
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                this.view.cancelEdit();
                this.showActive();
                this.view.focus();
            }
        });
        const nb = this.nameBox;
        nb.addEventListener('focus', () => nb.select());
        nb.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
                e.preventDefault();
                this.showActive();
                this.view.focus();
                return;
            }
            if (e.key !== 'Enter')
                return;
            e.preventDefault();
            this.goTo(nb.value.trim());
        });
        document.querySelector('#sh-fx').addEventListener('click', () => this.formulas.insertFunction());
    }
    /** The name box: go to a cell, a block or a sheet ("B5", "A1:C9", "Sheet2!A1", "Sheet2"). */
    goTo(text) {
        const wb = this.book;
        if (!wb || !text)
            return;
        const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(text);
        let sheetName = m ? (m[1] ?? m[2]).replace(/''/g, "'") : null;
        let ref = m ? m[3] : text;
        if (!m && wb.sheetNamed(text)) {
            sheetName = text;
            ref = 'A1';
        }
        if (!m && !parseRange(text.toUpperCase()) && this.formulas.goToName(text))
            return;
        if (sheetName !== null) {
            const i = wb.sheets.findIndex((s) => s.name.toLowerCase() === sheetName.toLowerCase());
            if (i < 0) {
                this.host.flash(`There is no sheet called "${sheetName}".`);
                return;
            }
            this.view.goSheet(i);
            // (typing that broke its cell's rule keeps the sheet where it is until its alert is answered)
            if (this.view.sheet !== wb.sheets[i])
                return;
        }
        const r = parseRange(ref.toUpperCase());
        if (!r && !m && this.formulas.nameSelection(text)) {
            this.showActive();
            return;
        }
        if (!r) {
            this.host.flash(`"${text}" isn't a cell, a block of cells (for example B5 or A1:C9) or a name.`);
            this.showActive();
            return;
        }
        this.view.select(r, { r: r.r1, c: r.c1 });
        this.view.focus();
    }
    fitBar() {
        const bar = this.bar;
        bar.style.height = 'auto';
        bar.style.height = `${Math.min(bar.scrollHeight, 96)}px`;
    }
    /** Typing in the cell changed (null: it ended). */
    typing(text) {
        if (text === null) {
            this.showActive();
            return;
        }
        if (document.activeElement !== this.bar) {
            this.bar.value = text;
            this.fitBar();
        }
    }
    /** F3 pastes a name, Shift+F3 opens Insert Function, Ctrl+F3 the Name Manager, Ctrl+Shift+F3 Create from Selection. */
    /** Shift+Alt+Right groups the selected rows or columns, Shift+Alt+Left ungroups them (Excel's keys). */
    outlineKey(e) {
        if (!e.shiftKey || !e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft'))
            return false;
        e.preventDefault();
        if (e.key === 'ArrowRight')
            this.outline.group();
        else
            this.outline.ungroup();
        return true;
    }
    /** Show or hide the formula bar (View > Formula Bar; dashboards have none). */
    showFormulaBar() {
        document.querySelector('#formula-bar').hidden = !!this.view.sheet?.dashboard || !formulaBarPrefs.shown;
        this.view.refresh();
    }
    f3(e) {
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.shiftKey)
            this.formulas.createFromSelection();
        else if (ctrl)
            this.formulas.nameManager();
        else if (e.shiftKey)
            this.formulas.insertFunction();
        else {
            const rc = this.view.screenRect(this.view.sel.active.r, this.view.sel.active.c);
            this.formulas.useInFormulaMenu(rc?.left ?? 200, (rc?.bottom ?? 200) + 2);
        }
    }
    /** The name box and formula bar show the active cell. */
    showActive() {
        const s = this.view.sheet;
        if (!s) {
            this.nameBox.value = '';
            this.bar.value = '';
            return;
        }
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
        }
        else if (cell?.structure) {
            const v = s.values.get(keyOf(r, c));
            this.bar.value = typeof v === 'string' && v ? v : '';
            this.bar.placeholder = 'A drawn structure (its SMILES shows here)';
            this.bar.readOnly = true;
            this.bar.title = '';
        }
        else {
            this.bar.value = s.effectiveInput(r, c) ?? '';
            this.bar.placeholder = '';
            this.bar.readOnly = false;
            this.bar.title = '';
        }
        this.fitBar();
    }
    // ---------------------------------------------------------------- the ribbon
    wireRibbon() {
        const rb = this.ribbon;
        rb.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-sh]');
            if (!btn)
                return;
            this.ribbonCommand(btn.dataset.sh, btn);
        });
        // the View and Page Layout tabs' on/off switches are checkboxes, as in Excel
        rb.addEventListener('change', (e) => {
            const box = e.target.closest('input[type=checkbox][data-sh]');
            if (box)
                this.ribbonCommand(box.dataset.sh, box);
        });
        // units for reaction conditions, before "Other…"
        const numfmt = rb.querySelector('#sh-numfmt');
        const units = document.createElement('optgroup');
        units.label = 'Units';
        for (const u of UNITS)
            units.append(new Option(`${u.name} (${u.unit})`, unitFormat(u)));
        numfmt.insertBefore(units, numfmt.querySelector('option[value=custom]'));
        numfmt.addEventListener('change', (e) => {
            const sel = e.target;
            const v = sel.value;
            if (v === 'custom') {
                this.focusFormat();
                return;
            }
            this.style('Number Format', { numFmt: v === 'General' ? undefined : v });
            sel.blur();
            this.view.focus();
        });
        // the size box: any size can be typed, as in every mode's Font group (G5-26)
        const sizeBox = rb.querySelector('#sh-size');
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
        sizeBox.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter')
            sizeBox.dispatchEvent(new Event('change')); });
        const font = rb.querySelector('#sh-font');
        font.addEventListener('change', () => { this.look.setFont(font.value); });
        font.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.look.setFont(font.value);
                this.view.focus();
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                this.showRibbonState();
                this.view.focus();
            }
        });
        for (const box of rb.querySelectorAll('[data-spark-opt]')) {
            box.addEventListener('change', () => {
                this.sparks.setOption(box.dataset.sparkOpt, box.checked);
                this.view.focus();
            });
        }
        // the ribbon's buttons keep the grid's focus, so keys go on working
        rb.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button'))
                e.preventDefault();
        });
        // ribbon tabs
        for (const b of rb.querySelectorAll('[data-sh-tab]'))
            b.addEventListener('click', () => this.showRibbonTab(b.dataset.shTab));
        // Table Design
        const table = () => this.tableHere();
        for (const box of rb.querySelectorAll('[data-table-opt]')) {
            box.addEventListener('change', () => {
                const t = table();
                if (!t)
                    return;
                const opt = box.dataset.tableOpt;
                if (opt === 'totals')
                    this.formatting.toggleTotals(t);
                else if (opt === 'header' && !box.checked) {
                    box.checked = true;
                    this.host.flash('A table keeps its header row here (Excel needs one to save it as a table). Use Convert to Range for plain cells.');
                }
                else
                    this.formatting.setTable(t, { [opt]: box.checked || undefined }, 'Table Options');
                this.view.focus();
            });
        }
        const name = rb.querySelector('#sh-table-name');
        name.addEventListener('change', () => {
            const t = table();
            const v = name.value.trim().replace(/\s+/g, '_');
            if (!t || !v)
                return;
            // (Excel's rules for a name: a letter or _ first, and nothing that reads as a cell, such as
            // Run1 or R1C1, which a PivotTable's source would read as cells)
            const problem = nameProblem(v);
            if (problem) {
                this.host.flash(problem.replace(/^A name/, 'A table name'));
                name.value = t.name;
                return;
            }
            // (a table's name is the workbook's: another table, on any sheet, or a defined name, may not have it)
            if (tableNames(this.book).some((n) => n.toLowerCase() === v.toLowerCase() && !(n === t.name))) {
                this.host.flash(`The name ${v} is already used in this workbook. Choose a unique table name.`);
                name.value = t.name;
                return;
            }
            this.formatting.setTable(t, { name: v }, 'Rename Table');
        });
        for (const [id, key] of [['#sh-table-header', 'header'], ['#sh-table-band', 'band']]) {
            rb.querySelector(id).addEventListener('change', (e) => {
                const t = table();
                if (!t)
                    return;
                this.formatting.setTable(t, { custom: { ...t.custom, [key]: e.target.value } }, 'Table Colors');
            });
        }
    }
    /** Show one of the ribbon's tabs. */
    showRibbonTab(name) {
        for (const x of this.ribbon.querySelectorAll('[data-sh-tab]'))
            x.setAttribute('aria-selected', String(x.dataset.shTab === name));
        for (const p of this.ribbon.querySelectorAll('[data-sh-panel]'))
            p.hidden = p.dataset.shPanel !== name;
    }
    /** The table the active cell is in. */
    tableHere() {
        const s = this.view.sheet;
        return s?.tableAt(this.view.sel.active.r, this.view.sel.active.c);
    }
    ribbonCommand(name, btn) {
        const b = btn.getBoundingClientRect();
        switch (name) {
            case 'text-colour':
                this.colourMenu(b.left, b.bottom + 2, 'color');
                return;
            case 'fill-colour':
                this.colourMenu(b.left, b.bottom + 2, 'fill');
                return;
            case 'borders':
                this.bordersMenu(b.left, b.bottom + 2);
                return;
            case 'use-in-formula':
                this.formulas.useInFormulaMenu(b.left, b.bottom + 2);
                return;
            case 'fn-cat': {
                const cat = btn.dataset.cat;
                if (CATEGORIES.includes(cat))
                    this.formulas.categoryMenu(cat, b.left, b.bottom + 2);
                return;
            }
            case 'insert':
                this.insertMenu(b.left, b.bottom + 2);
                return;
            case 'delete':
                this.deleteMenu(b.left, b.bottom + 2);
                return;
            case 'conditional-formatting':
                this.formatting.conditionalMenu(b.left, b.bottom + 2);
                return;
            case 'format-as-table':
                this.formatting.tableMenu(b.left, b.bottom + 2);
                return;
            case 'chart-type':
                this.charts.typeMenu(b.left, b.bottom + 2);
                return;
            case 'insert-shapes':
                this.objects.shapesMenu(b.left, b.bottom + 2);
                return;
            case 'page-margins':
                this.page.marginsMenu(b.left, b.bottom + 2);
                return;
            case 'page-orientation':
                this.page.orientationMenu(b.left, b.bottom + 2);
                return;
            case 'page-size':
                this.page.sizeMenu(b.left, b.bottom + 2);
                return;
            case 'print-area':
                this.page.printAreaMenu(b.left, b.bottom + 2);
                return;
            case 'page-breaks':
                this.page.breaksMenu(b.left, b.bottom + 2);
                return;
            case 'fit-wide':
                this.page.fitMenu(b.left, b.bottom + 2, 'wide');
                return;
            case 'fit-tall':
                this.page.fitMenu(b.left, b.bottom + 2, 'tall');
                return;
            case 'chart-fit':
                this.charts.fitMenu(b.left, b.bottom + 2);
                return;
            case 'chart-legend':
                this.charts.legendMenu(b.left, b.bottom + 2);
                return;
            case 'chart-palette':
                this.charts.paletteMenu(b.left, b.bottom + 2);
                return;
            case 'chart-errors':
                this.charts.errorsMenu(b.left, b.bottom + 2);
                return;
            case 'freeze-panes-menu':
                this.data.freezeMenu(b.left, b.bottom + 2);
                return;
            case 'find-select':
                this.findSelectMenu(b.left, b.bottom + 2);
                return;
            case 'fill-menu':
                this.fillMenu(b.left, b.bottom + 2);
                return;
            case 'paste-menu':
                this.pasteMenu(b.left, b.bottom + 2);
                return;
            case 'what-if':
                this.analysis.whatIfMenu(b.left, b.bottom + 2);
                return;
            case 'get-data':
                this.queries.getDataMenu(b.left, b.bottom + 2);
                return;
            case 'data-types':
                this.compounds.menu(b.left, b.bottom + 2);
                return;
            case 'insert-data':
                this.compounds.insertMenu(b.left, b.bottom + 2);
                return;
            case 'orientation':
                this.look.orientationMenu(b.left, b.bottom + 2);
                return;
            case 'cell-styles':
                this.look.cellStylesMenu(b.left, b.bottom + 2);
                return;
            case 'themes':
                this.look.themesMenu(b.left, b.bottom + 2);
                return;
            case 'theme-colours':
                this.look.coloursMenu(b.left, b.bottom + 2);
                return;
            case 'theme-fonts':
                this.look.fontsMenu(b.left, b.bottom + 2);
                return;
            case 'group-menu':
                this.outline.groupMenu(b.left, b.bottom + 2);
                return;
            case 'ungroup-menu':
                this.outline.ungroupMenu(b.left, b.bottom + 2);
                return;
            case 'spark-edit':
                this.sparks.editMenu(b.left, b.bottom + 2);
                return;
            case 'spark-style':
                this.sparks.styleMenu(b.left, b.bottom + 2);
                return;
            case 'spark-colour':
                this.sparks.colourMenu(b.left, b.bottom + 2);
                return;
            case 'spark-marker-colour':
                this.sparks.markerColourMenu(b.left, b.bottom + 2);
                return;
            case 'spark-axis':
                this.sparks.axisMenu(b.left, b.bottom + 2);
                return;
            case 'spark-empty':
                this.sparks.emptyMenu(b.left, b.bottom + 2);
                return;
            case 'spark-clear':
                this.sparks.clearMenu(b.left, b.bottom + 2);
                return;
            case 'pivot-layout':
                this.pivots.layoutMenu(b.left, b.bottom + 2);
                return;
            case 'pivot-subtotals':
                this.pivots.subtotalsMenu(b.left, b.bottom + 2);
                return;
            case 'pivot-grand':
                this.pivots.grandMenu(b.left, b.bottom + 2);
                return;
            case 'table-style': {
                const t = this.tableHere();
                if (t)
                    this.formatting.tableMenu(b.left, b.bottom + 2, (style) => this.formatting.setTable(t, { style }, 'Table Style'));
                return;
            }
        }
        if (!this.run(name))
            this.host.command?.(name);
    }
    statusZoom = null;
    /** The status bar's view buttons, zoom slider and percent (built on first use). */
    showStatusBar() {
        if (!this.statusZoom) {
            const bar = document.querySelector('#sheet-statusbar');
            if (!bar)
                return;
            this.statusZoom = statusZoom({
                get: () => this.view.zoom * 100,
                set: (pct) => this.view.setZoom(pct / 100),
                fit: { label: '100%', icon: ACTUAL_ICON, run: () => this.view.setZoom(1) },
                refocus: () => this.view.focus(),
                min: 25, max: 400,
            });
            bar.append(this.statusZoom.el);
            for (const b of bar.querySelectorAll('[data-sh]')) {
                b.addEventListener('mousedown', (e) => e.preventDefault());
                b.addEventListener('click', () => { this.run(b.dataset.sh); this.view.focus(); });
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
    cannotRun(name, lazy = false) {
        const s = this.view.sheet;
        if (!s || !this.book)
            return CAN_RUN_CHECKS.has(name) ? null : undefined;
        return this.canRun.why(s, this.view.sel, name, this.book.edits, lazy);
    }
    /** Sheet commands (from the ribbon, the menus and keys). False when the name isn't one. */
    run(name) {
        const v = this.view;
        if (!this.book || !v.sheet)
            return false;
        const a = v.sheet.styleAt(v.sel.active.r, v.sel.active.c) ?? {};
        // File > Print > Paper Size
        const paper = name.startsWith('sheet-paper-') ? name.slice('sheet-paper-'.length) : '';
        if (paper && paper in SHEET_PAPERS) {
            this.page.set('Paper Size', { paper: paper });
            return true;
        }
        // while typing in a cell, Bold, Italic and Underline are for the selected text (issue #503)
        const typing = name === 'cell-bold' ? 'bold' : name === 'cell-italic' ? 'italic' : name === 'cell-underline' ? 'underline' : name === 'cell-strike' ? 'strike' : null;
        if (typing && v.styleTyping(typing)) {
            this.showRibbonState();
            return true;
        }
        switch (name) {
            case 'cell-bold':
                this.style('Bold', { bold: !a.bold || undefined });
                break;
            case 'cell-italic':
                this.style('Italic', { italic: !a.italic || undefined });
                break;
            case 'cell-underline':
                this.style('Underline', { underline: !a.underline || undefined });
                break;
            // the rest of the shared Font group (G5-26): strikethrough, subscript and superscript on the
            // whole text of the cells, and a size step up or down
            case 'cell-strike':
                this.style('Strikethrough', { strike: !a.strike || undefined });
                break;
            case 'cell-sub':
                this.style('Subscript', { pos: a.pos === 'sub' ? undefined : 'sub' });
                break;
            case 'cell-sup':
                this.style('Superscript', { pos: a.pos === 'sup' ? undefined : 'sup' });
                break;
            case 'font-bigger':
            case 'font-smaller': {
                const n = stepSize(a.size ?? 11, name === 'font-bigger' ? 1 : -1);
                this.style('Font Size', { size: n === 11 ? undefined : n });
                break;
            }
            case 'align-left':
            case 'align-center':
            case 'align-right': {
                const al = name.slice(6);
                this.style('Align', { align: a.align === al ? undefined : al });
                break;
            }
            case 'valign-top':
            case 'valign-middle':
            case 'valign-bottom': {
                const al = name.slice(7);
                this.style('Align', { valign: al === 'bottom' ? undefined : al });
                break;
            }
            case 'wrap':
                this.style('Wrap Text', { wrap: !a.wrap || undefined });
                break;
            // on (as text is anyway, where it has formulas) or off for these cells
            case 'format-chem':
                this.style('Formula Style', { chem: this.chemShown() ? false : true });
                break;
            case 'cell-raise-charges':
                this.raiseCharges();
                break;
            case 'merge-cells':
                this.mergeCells();
                break;
            // the objects kept from Excel (not shown here), for a sheet that shouldn't take them back (review F2-R11)
            case 'remove-embedded-objects': {
                const n = v.sheet.ole?.length ?? 0;
                if (n)
                    this.edit('Remove Embedded Objects', (s) => { s.removeOle(); });
                this.host.flash(n ? `${n} embedded object${n > 1 ? 's' : ''} removed from this sheet.` : 'This sheet has no embedded objects.');
                break;
            }
            case 'format-general':
                this.style('Number Format', { numFmt: undefined });
                break;
            case 'format-number':
                this.style('Number Format', { numFmt: FORMATS.number });
                break;
            case 'format-percent':
                this.style('Number Format', { numFmt: FORMATS.percent });
                break;
            case 'format-scientific':
                this.style('Number Format', { numFmt: FORMATS.scientific });
                break;
            case 'decimals-more':
            case 'decimals-less':
                this.decimals(name === 'decimals-more' ? 1 : -1);
                break;
            case 'format-cells':
                this.focusFormat();
                break;
            case 'fill-down':
                this.fillDown();
                break;
            case 'fill-right':
                this.fillRight();
                break;
            case 'autosum':
                this.autoSum();
                break;
            case 'find':
                this.data.findReplace(false);
                break;
            case 'replace':
                this.data.findReplace(true);
                break;
            case 'find-next':
                this.data.findNext();
                break;
            case 'go-to':
                this.data.goTo();
                break;
            case 'go-to-special':
                this.data.goToSpecial();
                break;
            case 'fill-series':
                this.data.series();
                break;
            case 'flash-fill':
                this.data.flashFill();
                break;
            case 'paste-special':
                this.data.pasteSpecial();
                break;
            case 'paste-values':
                void this.paste(null, 'values');
                break;
            case 'paste-transpose':
                void this.pasteWith({ what: 'all', transpose: true });
                break;
            case 'text-to-columns':
                this.data.textToColumns();
                break;
            case 'remove-duplicates':
                this.data.removeDuplicates();
                break;
            case 'custom-sort':
                this.data.sortDialog();
                break;
            case 'advanced-filter':
                this.data.advancedFilter();
                break;
            case 'clear-filter':
                this.data.clearFilter();
                break;
            case 'freeze-panes':
                this.data.freeze('cell');
                break;
            case 'freeze-top-row':
                this.data.freeze('row');
                break;
            case 'freeze-first-col':
                this.data.freeze('col');
                break;
            case 'unfreeze-panes':
                this.data.freeze('off');
                break;
            case 'split-window':
                this.data.toggleSplit();
                break;
            case 'insert-cells':
                this.insertCells();
                break;
            case 'delete-cells':
                this.deleteCells();
                break;
            case 'hide-rows':
                this.hide('row', true);
                break;
            case 'unhide-rows':
                this.hide('row', false);
                break;
            case 'hide-cols':
                this.hide('col', true);
                break;
            case 'unhide-cols':
                this.hide('col', false);
                break;
            case 'insert-sheet':
                v.addSheet();
                break;
            case 'sort-up':
            case 'sort-down':
                void this.sort(name === 'sort-down');
                break;
            case 'filter':
                this.toggleFilter();
                break;
            case 'filter-structure':
                this.filterByStructure(v.sel.active.c);
                break;
            case 'freeze-header':
                this.freezeHeader();
                break;
            case 'property-column':
                void this.propertyColumns();
                break;
            case 'isotope-pattern':
                void this.isotopePattern();
                break;
            case 'reagent-table':
                this.reagentTable();
                break;
            case 'structure-from-name':
                void this.structureFromName();
                break;
            case 'draw-structure':
                this.drawStructure(v.sel.active.r, v.sel.active.c);
                break;
            case 'reset-calculated':
                this.resetCalculated();
                break;
            case 'manage-rules':
                this.formatting.manage();
                break;
            case 'new-rule':
                void this.formatting.ruleDialog(null);
                break;
            case 'insert-table':
                if (v.sheet.dashboard)
                    void this.dashUi.addTile('table');
                else
                    void this.formatting.formatAsTable(this.tableHere()?.style ?? 'TableStyleMedium2');
                break;
            case 'table-convert': {
                const t = this.tableHere();
                if (t)
                    this.formatting.convertToRange(t);
                break;
            }
            case 'table-colours-reset': {
                const t = this.tableHere();
                if (t)
                    this.formatting.setTable(t, { custom: undefined }, 'Table Colors');
                break;
            }
            case 'chart-scatter':
            case 'chart-line':
            case 'chart-column':
            case 'chart-bar':
            case 'chart-area':
            case 'chart-pie':
            case 'chart-combo':
            case 'chart-histogram':
            case 'chart-box':
            case 'chart-bubble':
            case 'chart-radar':
            case 'chart-sankey':
            case 'chart-treemap':
            case 'chart-decomp':
                if (v.sheet.dashboard) {
                    if (DASH_CHART_KINDS.includes(name.slice(6)))
                        void this.dashUi.addTile('chart', name.slice(6));
                    else
                        this.host.flash('Dashboard tiles support scatter, line, column, bar, area, pie, Sankey, treemap and decomposition tree charts. Insert this chart type on a sheet instead.', 5000);
                }
                else
                    this.charts.insert(name.slice(6));
                break;
            case 'chart-gallery':
                this.chartGallery.toggle(this.ribbon.querySelector('[data-sh="chart-gallery"]'));
                break;
            case 'dash-add-chart':
                void this.dashUi.addTile('chart');
                break;
            case 'dash-add-kpi':
                void this.dashUi.addTile('kpi');
                break;
            case 'dash-add-table':
                void this.dashUi.addTile('table');
                break;
            case 'dash-add-slicer':
                void this.dashUi.addTile('slicer');
                break;
            case 'dash-add-gallery':
                void this.dashUi.addTile('gallery');
                break;
            case 'dash-add-text':
                void this.dashUi.addTile('text');
                break;
            case 'dash-clear-filters':
                this.dashUi.clearFilters();
                break;
            case 'dash-settings':
                v.dash.pick(null);
                this.renderPanel();
                this.dashUi.focusPanel();
                break;
            case 'insert-dashboard':
                v.addDashboard();
                break;
            case 'chart-add-series':
                void this.charts.addSeries();
                break;
            case 'chart-edit':
                this.charts.focusPanel();
                break;
            case 'chart-titles':
                void this.charts.titles();
                break;
            case 'chart-axes':
                void this.charts.axes();
                break;
            case 'chart-labels':
                this.charts.toggleLabels();
                break;
            case 'chart-copy':
                void this.charts.copyPicture();
                break;
            case 'chart-save':
                void this.charts.savePicture();
                break;
            case 'chart-delete':
                this.charts.deleteChart();
                break;
            case 'copy':
                if (this.pageInk?.copy(null, false))
                    break;
                if (this.charts.chart)
                    void this.charts.copyPicture();
                else if (v.selectedObject)
                    this.host.flash('Use Duplicate on the right-click menu to copy a picture or shape.');
                else
                    void this.copy();
                break;
            // a chart or picture isn't cut (a paste can't bring it back): cells under it aren't either
            case 'cut':
                if (this.pageInk?.copy(null, true))
                    break;
                if (this.charts.chart || v.selectedObject)
                    this.host.flash('Cut works on cells. Use Copy for a picture of this, or Delete to remove it.');
                else
                    void this.copy(true);
                break;
            case 'paste':
                void this.paste(null);
                break;
            case 'clear-contents':
                if (!this.pageInk?.erase())
                    v.clearSelection();
                break;
            // (clearing cells cancels a pending Cut, as Delete does: a Paste would move the blanks)
            // (as in Excel, an edit ends a pending Cut)
            // (every area of the selection, in one step, as the formatting commands go over them)
            case 'clear-all':
                this.edit('Clear', (s) => { for (const a of v.areas())
                    s.clear(a, 'all'); });
                this.endCut();
                break;
            case 'clear-formats':
                this.edit('Clear Formats', (s) => { for (const a of v.areas())
                    s.clear(a, 'formats'); });
                this.endCut();
                break;
            case 'new-note':
                void this.notes.newNote();
                break;
            case 'new-comment':
                void this.notes.newComment();
                break;
            case 'edit-note':
                this.notes.edit();
                break;
            case 'delete-note':
            case 'delete-comment':
                this.notes.remove();
                break;
            case 'insert-link':
                void this.editLink();
                break;
            case 'remove-link':
                this.removeLinks();
                break;
            case 'open-link': {
                const l = v.linkOf(v.sel.active.r, v.sel.active.c);
                if (l)
                    void followLink(l);
                else
                    this.host.flash('The cell has no link.');
                break;
            }
            case 'show-note':
                this.notes.toggleShown();
                break;
            case 'show-all-notes':
                this.notes.toggleShowAll();
                this.showRibbonState();
                break;
            case 'convert-notes':
                this.notes.convertNotes();
                break;
            case 'prev-comment':
            case 'next-comment':
                this.notes.step(name === 'next-comment');
                break;
            case 'data-validation':
                this.validation.dialog();
                break;
            case 'insert-function':
                this.formulas.insertFunction();
                break;
            case 'name-manager':
                this.formulas.nameManager();
                break;
            case 'define-name':
                void this.formulas.defineName();
                break;
            case 'names-from-selection':
                this.formulas.createFromSelection();
                break;
            case 'circle-invalid':
                this.validation.toggleCircles();
                this.showRibbonState();
                break;
            case 'pick-from-list':
                v.openDropDown();
                break;
            case 'insert-picture-sheet':
                void this.objects.insertPicture();
                break;
            case 'insert-text-box':
                this.objects.insertTextBox();
                break;
            case 'format-object':
                void this.objects.format();
                break;
            case 'print-titles':
                void this.page.printTitles();
                break;
            case 'page-setup':
                void this.page.pageSetupWindow();
                break;
            case 'header-footer':
                void this.page.headerFooter();
                break;
            case 'page-scale':
                void this.page.scaleWindow();
                break;
            case 'print-gridlines':
                this.page.toggle('gridlines');
                break;
            case 'print-headings':
                this.page.toggle('headings');
                break;
            case 'show-page-breaks': {
                v.showPageBreaks = !v.showPageBreaks;
                v.refresh();
                this.showRibbonState();
                // an empty sheet has no pages, so no breaks to show yet
                if (v.showPageBreaks && !v.sheet.usedRange() && !v.sheet.pageSetup?.printArea?.length)
                    this.host.flash('Page breaks show as dashed lines once the sheet has something to print.', 4000);
                break;
            }
            case 'insert-page-break':
                this.page.insertBreak();
                break;
            case 'set-print-area':
                this.page.setPrintArea(false);
                break;
            case 'add-print-area':
                this.page.setPrintArea(true);
                break;
            case 'remove-page-break':
                this.page.removeBreak();
                break;
            case 'reset-page-breaks':
                this.page.set('Reset Page Breaks', { rowBreaks: undefined, colBreaks: undefined });
                break;
            case 'sheet-margins-normal':
            case 'sheet-margins-wide':
            case 'sheet-margins-narrow':
                this.page.margins(name.slice('sheet-margins-'.length));
                break;
            case 'sheet-margins-custom':
                void this.page.pageSetupWindow('margins');
                break;
            case 'sheet-portrait':
                this.page.set('Orientation', { orientation: undefined });
                break;
            case 'sheet-landscape':
                this.page.set('Orientation', { orientation: 'landscape' });
                break;
            case 'sheet-no-scaling':
                this.page.scaling('none');
                break;
            case 'sheet-fit-page':
                this.page.scaling('page');
                break;
            case 'sheet-fit-columns':
                this.page.scaling('columns');
                break;
            case 'sheet-fit-rows':
                this.page.scaling('rows');
                break;
            case 'clear-print-area':
                this.page.set('Clear Print Area', { printArea: undefined });
                break;
            case 'print-preview':
                this.host.print?.();
                break;
            case 'data-analysis':
                this.analysis.dataAnalysis();
                break;
            case 'indent-more':
            case 'indent-less':
                this.look.indent(name === 'indent-more' ? 1 : -1);
                break;
            case 'subtotal':
                this.outline.subtotal();
                break;
            case 'group':
                this.outline.group();
                break;
            case 'ungroup':
                this.outline.ungroup();
                break;
            case 'auto-outline':
                this.outline.autoOutline();
                break;
            case 'clear-outline':
                this.outline.clear();
                break;
            case 'show-detail':
            case 'hide-detail':
                this.outline.detail(name === 'show-detail');
                break;
            case 'outline-settings':
                this.outline.settings();
                break;
            case 'view-normal':
                this.views.layout('normal');
                break;
            case 'view-page-layout':
                this.views.layout('pageLayout');
                break;
            case 'view-break-preview':
                this.views.layout('pageBreakPreview');
                break;
            case 'custom-views':
                this.views.customViews();
                break;
            case 'view-gridlines':
                this.views.toggle('gridlines');
                break;
            case 'view-headings':
                this.views.toggle('headings');
                break;
            case 'view-formula-bar':
                this.views.toggleFormulaBar();
                break;
            case 'spark-line':
            case 'spark-column':
            case 'spark-winloss':
                this.sparks.insert(name.slice(6));
                break;
            case 'spark-type-line':
            case 'spark-type-column':
            case 'spark-type-winloss':
                this.sparks.setKind(name.slice(11));
                break;
            case 'goal-seek':
                this.analysis.goalSeekWindow();
                break;
            case 'data-table':
                this.analysis.dataTableWindow();
                break;
            case 'solver':
                this.analysis.solverWindow();
                break;
            case 'insert-pivot':
                this.pivots.insertWindow();
                break;
            case 'insert-pivot-chart':
                this.pivots.pivotChart();
                break;
            case 'pivot-fields':
                this.pivots.toggleFields();
                break;
            case 'pivot-refresh':
                this.pivots.refresh();
                break;
            case 'refresh-all':
                void this.refreshAll();
                break;
            case 'from-text':
                void this.queries.fromText();
                break;
            case 'from-json':
                void this.queries.fromJson();
                break;
            case 'from-web':
                void this.queries.fromWeb();
                break;
            case 'from-workbook':
                void this.queries.fromWorkbook();
                break;
            case 'queries-pane':
                this.queries.queriesPane();
                break;
            case 'compound':
                void this.compounds.convert(true);
                break;
            case 'compound-refresh':
                void this.compounds.refreshCards();
                break;
            case 'compound-text':
                this.compounds.toText();
                break;
            case 'pivot-source':
                this.pivots.changeSource();
                break;
            case 'pivot-clear':
                this.pivots.clear();
                break;
            case 'pivot-select':
                this.pivots.selectReport();
                break;
            case 'pivot-details':
                this.pivots.showDetails();
                break;
            case 'alt-text':
                void this.altText();
                break;
            default: return false;
        }
        return true;
    }
    /** Refresh All: every query reads its source again, then every PivotTable (which may read a query's table). */
    async refreshAll() {
        const wb = this.book;
        if (!wb)
            return;
        if (!wb.queries.length) {
            this.pivots.refreshAll();
            return;
        }
        this.host.flash(`Refreshing ${wb.queries.length} quer${wb.queries.length > 1 ? 'ies' : 'y'}…`, 60000);
        // the sources are read first; then the queries' tables and the PivotTables are written as one step
        const read = await this.queries.readQueries();
        // (the sources take time to read: with another workbook showing now, nothing is written, and the cursor of this edit is not its)
        if (this.book !== wb) {
            this.host.flash('Refresh All was not done: another workbook is showing now.', 6000);
            return;
        }
        const problems = [...read.problems];
        let piv = { count: 0, problems: [] };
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
    async altText() {
        const v = this.view;
        const chart = v.selectedChart;
        if (chart) {
            const got = await askAltText(chart.title?.trim() ? `"${chart.title.trim()}"` : 'chart', chart.alt);
            const cur = v.sheet?.charts.find((c) => c.id === chart.id);
            if (got === null || !cur)
                return false;
            v.replaceChart({ ...cur, alt: got || undefined }, 'Alt Text');
            return true;
        }
        const o = v.objSel !== null ? v.sheet?.objects.find((x) => x.id === v.objSel) : undefined;
        if (o) {
            const got = await askAltText(o.kind === 'picture' ? 'picture' : 'shape', o.descr);
            const cur = v.sheet?.objects.find((x) => x.id === o.id);
            if (got === null || !cur)
                return false;
            v.replaceObject({ ...cur, descr: got || undefined }, 'Alt Text');
            return true;
        }
        this.host.flash('Click a chart or picture first, then Alt Text.');
        return false;
    }
    /** Go to what an accessibility issue is about: a cell, chart, picture or sheet. */
    goToIssue(p) {
        const v = this.view;
        if (!this.book || !('sheet' in p))
            return;
        v.goSheet(p.sheet);
        const s = this.book.sheets[p.sheet];
        if (p.kind === 'cell')
            v.selectCell(p.row, p.col);
        else if (p.kind === 'sheet-chart') {
            const c = s.charts.find((x) => x.id === p.id);
            if (c) {
                v.selectCell(c.at.row, c.at.col);
                v.pickChart(c.id);
            }
        }
        else if (p.kind === 'sheet-object') {
            const o = s.objects.find((x) => x.id === p.id);
            if (o) {
                v.selectCell(o.at.row, o.at.col);
                v.pickObject(o.id);
            }
        }
    }
    /** Change the look of the selected cells. */
    /**
     * Raise Charge Digits on the selected cells' text (text/charge-digits.ts): each ion's charge
     * digits and sign go up as a run of their own (Fe₃⁺ → Fe³⁺, SO₄₂⁻ → SO₄²⁻); one undo step. A
     * number, date or formula is left alone, and an ion that could be read two ways is named in the
     * status bar.
     */
    raiseCharges() {
        const v = this.view, s = v.sheet;
        if (!s)
            return;
        v.commitEdit();
        const changes = [];
        const notes = [];
        for (const a of v.areas()) {
            // (only the cells in use, in reading order: a whole column or a big selection is looked at whole, none skipped)
            const R = s.clip(a);
            if (!R)
                continue;
            for (const k of s.keysIn(R).sort((x, y) => x - y)) {
                const r = rowOf(k), c = colOf(k);
                const cell = s.cell(r, c);
                if (!cell?.input || !canHoldRuns(cell.input))
                    continue;
                const text = typedText(cell.input);
                const looks = looksOf(text, runsOf(cell));
                const edits = chargeDigitEdits(text, (i) => looks[i]?.pos === 'sup');
                if (chargeNote.text)
                    notes.push(chargeNote.text);
                if (!edits.length)
                    continue;
                for (const e of edits)
                    for (let i = e.start; i < e.end; i++)
                        looks[i] = { ...looks[i], pos: 'sup' };
                changes.push({ r, c, runs: runsFrom(text, looks) });
            }
        }
        // (only the runs change: the cell keeps everything else it holds, a compound's card, a drawing, an
        // array formula's block, which typing the text in again would drop; outside review of #1302)
        if (changes.length)
            this.edit('Raise Charge Digits', (sh) => {
                for (const ch of changes) {
                    const old = sh.cell(ch.r, ch.c);
                    if (old)
                        sh.setCell(ch.r, ch.c, { ...old, runs: runsOf({ input: old.input, runs: ch.runs }) });
                }
            });
        if (notes.length)
            this.host.flash(notes[0], 6000);
        else if (!changes.length)
            this.host.flash('No charges to raise: select cells with ions such as Fe³⁺ or SO₄²⁻.');
    }
    style(label, patch) {
        const v = this.view;
        this.edit(label, (s) => { for (const a of v.areas())
            s.patchStyle(growToMerges(s, a), patch); });
    }
    // ---------------------------------------------------------------- links
    /** Insert > Link (Ctrl+K): link the selected cells to a web page, DOI, file, e-mail address or cell. */
    async editLink() {
        const v = this.view, wb = this.book, s = v.sheet;
        if (!wb || !s)
            return;
        v.commitEdit();
        const { r, c } = v.sel.active;
        const cell = s.cell(r, c);
        const formula = !!cell?.input?.startsWith('=');
        const shown = formula ? null : s.shownText(r, c);
        const places = wb.sheets.filter((x) => !x.dashboard).map((x) => ({ link: `#${x.name}`, label: x.name }));
        const old = cell?.link ? cellOfLink(cell.link) : null;
        const got = await askLink({
            text: shown, link: cell?.link && old ? `#${old.sheet ?? s.name}` : cell?.link, places, placeTitle: 'Cell in this workbook',
            placeTyped: { label: 'Cell', value: old?.cell ?? 'A1', make: (sheet, ref) => { const at = ref.trim().replace(/\$/g, '').toUpperCase(); return parseCellRef(at) ? cellLink(sheet.slice(1), at) : null; } },
        });
        v.focus();
        if (!got || this.view.sheet !== s)
            return;
        if ('remove' in got) {
            this.removeLinks();
            return;
        }
        // a whole row or column is linked as far as the cells in use go; any other block, all of it
        const range = growToMerges(s, usedPart(v.sel.range, s.lastRow, s.lastCol));
        const width = range.c2 - range.c1 + 1;
        const rowsDone = Math.min(range.r2, range.r1 + Math.max(0, Math.floor(MAX_CELLS / width) - 1));
        this.edit(cell?.link ? 'Edit Link' : 'Insert Link', (sh) => {
            for (let row = range.r1; row <= rowsDone; row++) {
                for (let col = range.c1; col <= range.c2; col++) {
                    sh.setLink(row, col, got.link);
                    // the text shown: what was typed in the window (the active cell), or the address in an empty cell
                    if (row === r && col === c && got.text !== undefined && got.text !== shown)
                        sh.setInput(row, col, got.text || describeLink(got.link));
                    else if (!sh.cell(row, col)?.input && !sh.cell(row, col)?.structure)
                        sh.setInput(row, col, describeLink(got.link));
                }
            }
            // Excel's Hyperlink look: blue and underlined
            sh.patchStyle({ ...range, r2: rowsDone }, { color: LINK_COLOUR, underline: true });
        });
        if (rowsDone < range.r2)
            this.host.flash(`That is more cells than one link can go on at once: the first ${rowsDone - range.r1 + 1} rows are linked.`, 6000);
    }
    /** Remove Link (Excel's Clear Hyperlinks): the selected cells keep their text, without the blue and the underline. */
    removeLinks() {
        const v = this.view, s = v.sheet;
        if (!s)
            return;
        const range = growToMerges(s, v.sel.range);
        const keys = s.keysIn(range).filter((k) => s.cells.get(k)?.link);
        if (!keys.length) {
            this.host.flash('No links in the selected cells.');
            return;
        }
        this.edit('Remove Link', (sh) => {
            for (const k of keys) {
                const c = sh.cells.get(k);
                const st = c.style && c.style.color?.toLowerCase() === LINK_COLOUR ? { ...c.style, color: undefined, underline: undefined } : c.style;
                sh.setCell(rowOf(k), colOf(k), { ...c, link: undefined, style: st });
            }
        });
    }
    /** Go to a cell a link points to (#Sheet1!B4); false when there is no such sheet or cell. */
    goToPlace(link) {
        const wb = this.book, v = this.view;
        const at = cellOfLink(link);
        if (!wb || !at)
            return false;
        const i = at.sheet === null ? wb.active : wb.sheets.findIndex((x) => x.name.toLowerCase() === at.sheet.toLowerCase());
        const ref = parseCellRef(at.cell);
        if (i < 0 || !ref)
            return false;
        v.goSheet(i);
        v.selectCell(ref.row, ref.col);
        v.focus();
        return true;
    }
    /** One undoable change to the sheet showing, remembering the selection for undo. */
    edit(label, fn, after, keepTyping = false) {
        const wb = this.book;
        const s = this.view.sheet;
        if (!wb || !s)
            return;
        if (!keepTyping)
            this.view.commitEdit();
        wb.edit(label, () => fn(s), this.view.place(), after ? () => ({ sheet: s, sel: after() }) : undefined);
        this.view.refresh();
        this.schedulePanel();
    }
    /**
     * One undoable change to a given sheet, for work that awaited (names read, look-ups): the sheet
     * may no longer be the one showing, and is then changed where it is. False when its workbook
     * was closed or the sheet deleted meanwhile. Typing in a cell goes on (keepTyping) for results
     * that arrive by themselves.
     */
    editSheet(s, label, fn, sel, keepTyping = false, after) {
        const wb = s.wb;
        if (!this.host.isOpen(wb) || !wb.sheets.includes(s))
            return false;
        if (wb === this.book && s === this.view.sheet) {
            this.edit(label, fn, after, keepTyping);
            return true;
        }
        wb.edit(label, () => fn(s), sel ? { sheet: s, sel } : undefined, after ? () => ({ sheet: s, sel: after() }) : undefined);
        if (wb === this.book) {
            this.view.refresh();
            this.schedulePanel();
        }
        else
            this.host.changed(wb);
        return true;
    }
    /** Format Painter: the formats of the cells selected (null with no sheet). */
    pickFormats() {
        const s = this.view.sheet;
        if (!s)
            return null;
        this.view.commitEdit();
        return s.copy(this.view.sel.range);
    }
    /** Format Painter: give the cells just clicked or dragged over the formats picked up. */
    paintFormats(block) {
        let target = this.view.sel.range;
        this.edit('Format Painter', (sh) => { target = paintCells(sh, block, target); }, () => target);
        this.view.select(target, { r: target.r1, c: target.c1 });
    }
    /** Format Favorites: the look of the selected shape or text box, else of the active cell. */
    favoriteLook() {
        const s = this.view.sheet;
        if (!s)
            return null;
        this.view.commitEdit();
        const o = this.view.selectedObject;
        if (o) {
            if (o.kind === 'picture')
                return null;
            const k = objectLook(o);
            const run = { ...(o.bold ? { bold: true } : {}), ...(o.italic ? { italic: true } : {}), ...(o.font ? { font: o.font } : {}), ...(o.size ? { size: o.size } : {}), color: k.color };
            return {
                shape: { filled: k.fill !== 'none', ...(k.fill !== 'none' ? { fillColor: k.fill } : {}), lineWidth: k.line === 'none' ? 0 : k.lineW, ...(k.line !== 'none' ? { color: k.line } : {}) },
                text: { run, ...(o.align ? { justify: o.align } : {}) },
                colour: { color: k.color },
            };
        }
        return cellFavoriteLook(s.styleAt(this.view.sel.active.r, this.view.sel.active.c) ?? {});
    }
    /** Format Favorites: give the selected shape or text box, or the selected cells, a favorite's look (one undo step). */
    paintFavorite(look, name) {
        const s = this.view.sheet;
        if (!s)
            return false;
        this.view.commitEdit();
        const o = this.view.selectedObject;
        if (o) {
            if (o.kind === 'picture')
                return false;
            const next = { ...o };
            const sh = look.shape, run = look.text?.run;
            // (a shape's fill with no color of its own is its outline's color, as the shape is drawn, and as cells take it: favoriteCellLook)
            const fill = sh?.filled ? sh.fillColor ?? sh.color : undefined;
            if (sh?.filled !== undefined)
                next.fill = fill ?? 'none';
            if (sh?.lineWidth !== undefined) {
                if (sh.lineWidth <= 0)
                    next.line = 'none';
                else {
                    next.lineW = sh.lineWidth;
                    if (sh.color)
                        next.line = sh.color;
                }
            }
            else if (sh?.color)
                next.line = sh.color;
            // (a look's own color, with no text color, is its outline's: not the text's when the fill is that color too)
            const color = run?.color ?? look.colour?.color;
            if (color && (run?.color || !fill || color.toLowerCase() !== fill.toLowerCase()))
                next.color = color;
            if (run?.bold !== undefined)
                next.bold = run.bold || undefined;
            if (run?.italic !== undefined)
                next.italic = run.italic || undefined;
            if (run?.font)
                next.font = run.font;
            if (run?.size)
                next.size = run.size;
            const j = look.text?.justify;
            if (j === 'left' || j === 'center' || j === 'right')
                next.align = j;
            this.view.replaceObject(next, `Format Favorite “${name}”`);
            return true;
        }
        const got = favoriteCellLook(look);
        if (!got)
            return false;
        this.edit(`Format Favorite “${name}”`, (sh) => {
            for (const a of this.view.areas()) {
                const R = growToMerges(sh, a);
                sh.patchStyle(R, got.patch);
                if (got.borders)
                    sh.patchStyle(R, { borders: got.borders });
            }
        });
        return true;
    }
    decimals(delta) {
        const v = this.view;
        const s = v.sheet;
        const { r, c } = v.sel.active;
        const code = changeDecimals(s.styleAt(r, c)?.numFmt, delta, s.shownText(r, c));
        this.style(delta > 0 ? 'More Decimal Places' : 'Fewer Decimal Places', { numFmt: code === 'General' ? undefined : code });
    }
    mergeCells() {
        const v = this.view;
        const s = v.sheet;
        const R = v.sel.range;
        const m = s.mergeAt(v.sel.active.r, v.sel.active.c);
        if (m && R.r1 >= m.r1 && R.r2 <= m.r2 && R.c1 >= m.c1 && R.c2 <= m.c2) {
            this.edit('Unmerge', (sh) => sh.unmerge(m));
            return;
        }
        if (R.r1 === R.r2 && R.c1 === R.c2) {
            this.host.flash('Select two or more cells to merge.');
            return;
        }
        if (R.r2 - R.r1 > 5000 || R.c2 - R.c1 > 500) {
            this.host.flash('That is too large a block to merge.');
            return;
        }
        const filled = s.keysIn(R).filter((k) => s.cells.get(k)?.input || s.cells.get(k)?.structure);
        if (filled.length > 1)
            this.host.flash('Merging keeps only the first value, reading from the upper left (Undo brings the others back).', 6000);
        this.edit('Merge and Center', (sh) => {
            // (Sheet.merge keeps the first value when the top-left cell is empty, and clears the rest)
            sh.merge(R);
            sh.patchStyle({ r1: R.r1, c1: R.c1, r2: R.r1, c2: R.c1 }, { align: 'center' });
        });
    }
    colourMenu(x, y, which) {
        dismissPopupMenu();
        const m = document.createElement('div');
        m.className = 'menu popup-menu colour-menu';
        m.setAttribute('role', 'menu');
        const grid = document.createElement('div');
        grid.className = 'colour-grid';
        const pick = (c) => {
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
        const close = (e) => {
            if (e instanceof KeyboardEvent && e.key !== 'Escape')
                return;
            if (e instanceof PointerEvent && m.contains(e.target))
                return;
            m.remove();
            document.removeEventListener('pointerdown', close, true);
            document.removeEventListener('keydown', close, true);
        };
        setTimeout(() => { document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', close, true); });
    }
    bordersMenu(x, y) {
        const v = this.view;
        const set = (how, label) => () => this.edit(label, (s) => s.setBorders(growToMerges(s, v.sel.range), how));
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
    findSelectMenu(x, y) {
        const special = (kind) => () => {
            const v = this.view;
            const got = goToSpecial(v.sheet, v.sel.range, v.sel.active, { kind });
            if (got)
                v.selectAreas(got);
            else
                this.host.flash('No cells were found.');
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
    fillMenu(x, y) {
        popupMenu(x, y, [
            ['Down (Ctrl+D)', () => this.run('fill-down')],
            ['Right (Ctrl+R)', () => this.run('fill-right')],
            ['Series…', () => this.run('fill-series')],
            ['Flash Fill (Ctrl+E)', () => this.run('flash-fill')],
        ]);
    }
    /** Home > Paste ▾ */
    pasteMenu(x, y) {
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
    insertMenu(x, y) {
        popupMenu(x, y, [
            ['Insert Sheet Rows', () => this.insertCells('row')],
            ['Insert Sheet Columns', () => this.insertCells('col')],
            ['Insert Sheet', () => this.view.addSheet()],
        ]);
    }
    deleteMenu(x, y) {
        popupMenu(x, y, [
            ['Delete Sheet Rows', () => this.deleteCells('row')],
            ['Delete Sheet Columns', () => this.deleteCells('col')],
            ['Delete Sheet', () => this.view.deleteSheet()],
        ]);
    }
    /** Ends a pending Cut (its marching ants go). */
    endCut() {
        if (!this.clip?.cut)
            return;
        this.clip = null;
        this.view.copied = null;
        this.view.render();
    }
    /** A column delete waits for substructure matches: a second one meanwhile is not made. */
    deleteWaiting = false;
    wholeRows(R) { return R.c1 === 0 && R.c2 >= MAX_COLS - 1; }
    wholeCols(R) { return R.r1 === 0 && R.r2 >= MAX_ROWS - 1; }
    insertCells(kind) {
        const v = this.view;
        const R = v.sel.range;
        kind ??= this.wholeRows(R) ? 'row' : this.wholeCols(R) ? 'col' : undefined;
        if (!kind) {
            const b = this.ribbon.querySelector('[data-sh=insert]').getBoundingClientRect();
            this.insertMenu(b.left, b.bottom + 2);
            return;
        }
        const n = kind === 'row' ? Math.min(R.r2, R.r1 + 999) - R.r1 + 1 : Math.min(R.c2, R.c1 + 199) - R.c1 + 1;
        // as Excel does, nothing is inserted (and nothing is undone) when it would push something off the sheet
        if (v.sheet?.insertLosesData(kind, kind === 'row' ? R.r1 : R.c1, n)) {
            this.host.flash(SHIFT_OFF_SHEET, 8000);
            return;
        }
        this.edit(kind === 'row' ? 'Insert Sheet Rows' : 'Insert Sheet Columns', (s) => (kind === 'row' ? s.insertRows(R.r1, n) : s.insertCols(R.c1, n)));
    }
    deleteCells(kind) {
        const v = this.view;
        const R = v.sel.range;
        kind ??= this.wholeRows(R) ? 'row' : this.wholeCols(R) ? 'col' : undefined;
        if (!kind) {
            const b = this.ribbon.querySelector('[data-sh=delete]').getBoundingClientRect();
            this.deleteMenu(b.left, b.bottom + 2);
            return;
        }
        const s = v.sheet;
        const n = deleteCount(R, kind, kind === 'row' ? s.lastRow : s.lastCol);
        const run = () => this.edit(kind === 'row' ? 'Delete Sheet Rows' : 'Delete Sheet Columns', (sh) => (kind === 'row' ? sh.deleteRows(R.r1, n) : sh.deleteCols(R.c1, n)));
        // a filtered column going shows the rows the other conditions let through: when a condition's
        // column is among those deleted, the matches of the substructure conditions left are found
        // first, so a row that fails one is not shown as unknown
        const inR = (c) => c >= R.c1 && c < R.c1 + n;
        const conds = kind === 'col' && s.filter ? Object.entries(s.filter.conditions) : [];
        const subs = conds.some(([c]) => inR(Number(c))) ? conds.filter(([c, cond]) => cond.kind === 'substructure' && !inR(Number(c))) : [];
        if (!subs.length) {
            run();
            return;
        }
        if (this.deleteWaiting)
            return;
        const rows = s.filterRows();
        this.book?.recalc();
        if (rows)
            for (const [c, cond] of subs)
                for (let r = rows.r1; r <= rows.r2; r++)
                    s.passes(r, Number(c), cond);
        if (!this.chem.busy) {
            run();
            return;
        }
        const wb = this.book;
        const mark = wb.historyMark;
        this.deleteWaiting = true;
        this.host.flash('Finding which rows match…', 60000);
        void (async () => {
            try {
                await this.chem.settled();
            }
            finally {
                this.deleteWaiting = false;
            }
            this.host.flash('', 0);
            // anything changed meanwhile (an edit, Undo, another sheet or selection): the delete is not made
            const now = wb.historyMark, sel = this.view.sel.range;
            if (this.book !== wb || this.view.sheet !== s || now[0] !== mark[0] || now[1] !== mark[1]
                || sel.r1 !== R.r1 || sel.c1 !== R.c1 || sel.r2 !== R.r2 || sel.c2 !== R.c2)
                return;
            wb.recalc();
            run();
        })();
    }
    hide(kind, hide) {
        const v = this.view;
        const R = v.sel.range;
        this.edit(hide ? (kind === 'row' ? 'Hide rows' : 'Hide columns') : (kind === 'row' ? 'Show rows' : 'Show columns'), (sh) => {
            if (kind === 'row') {
                if (hide)
                    for (let r = R.r1, end = this.reachOf(R, 'row'); r <= end; r++)
                        sh.setRowHidden(r, true);
                else
                    for (const r of [...sh.hiddenRows.keys()])
                        if (r >= R.r1 && r <= R.r2)
                            sh.setRowHidden(r, false);
            }
            else {
                if (hide)
                    for (let c = R.c1, end = this.reachOf(R, 'col'); c <= end; c++)
                        sh.setColHidden(c, true);
                else
                    for (const c of [...sh.hiddenCols.keys()])
                        if (c >= R.c1 && c <= R.c2)
                            sh.setColHidden(c, false);
            }
        });
    }
    /** The last row (column) a command on whole rows (columns) reaches; says so when that stops short of the selection's end. */
    reachOf(R, kind) {
        const used = kind === 'row' ? this.view.sheet.lastRow : this.view.sheet.lastCol;
        const end = lastLine(R, kind, used);
        if (cutShort(R, kind, used)) {
            const n = end - (kind === 'row' ? R.r1 : R.c1) + 1;
            this.host.flash(`Only the first ${n.toLocaleString('en-US')} ${kind === 'row' ? 'rows' : 'columns'} selected are changed. Select the rest again to change those too.`, 6000);
        }
        return end;
    }
    /** Not too many cells to fill in one step? Says so when there are. */
    fillable(R) {
        if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) <= MAX_CELLS)
            return true;
        this.host.flash('That is too many cells to fill at once: select fewer.', 6000);
        return false;
    }
    /** Ctrl+D: the top row of the selection copied down it (or the cell above, with one row selected). */
    fillDown() {
        const v = this.view;
        const s = v.sheet;
        // (only a selection that runs to the end of the sheet is cut down to the cells in use: cells selected below the data are filled)
        const R = usedPart(v.sel.range, Math.max(s.lastRow, s.lastDataRow), s.lastCol);
        if (!this.fillable(R))
            return;
        if (R.r1 === R.r2) {
            if (R.r1 === 0)
                return;
            this.edit('Fill Down', (sh) => sh.fill({ ...R, r1: R.r1 - 1, r2: R.r1 - 1 }, { ...R, r1: R.r1 - 1 }));
        }
        else
            this.edit('Fill Down', (sh) => sh.fill({ ...R, r2: R.r1 }, R));
    }
    fillRight() {
        const v = this.view;
        const s = v.sheet;
        const R = usedPart(v.sel.range, Math.max(s.lastRow, s.lastDataRow), s.lastCol);
        if (!this.fillable(R))
            return;
        if (R.c1 === R.c2) {
            if (R.c1 === 0)
                return;
            this.edit('Fill Right', (sh) => sh.fill({ ...R, c1: R.c1 - 1, c2: R.c1 - 1 }, { ...R, c1: R.c1 - 1 }));
        }
        else
            this.edit('Fill Right', (sh) => sh.fill({ ...R, c2: R.c1 }, R));
    }
    /** Alt+=: SUM of the numbers above the cell (or to its left), ready to check and press Enter. */
    autoSum() {
        const v = this.view;
        const s = v.sheet;
        const { r, c } = v.sel.active;
        const num = (rr, cc) => typeof s.values.get(keyOf(rr, cc)) === 'number';
        let top = r;
        while (top > 0 && num(top - 1, c))
            top--;
        if (top < r) {
            v.editCell(`=SUM(${cellName(top, c)}:${cellName(r - 1, c)})`);
            return;
        }
        let left = c;
        while (left > 0 && num(r, left - 1))
            left--;
        if (left < c) {
            v.editCell(`=SUM(${cellName(r, left)}:${cellName(r, c - 1)})`);
            return;
        }
        v.editCell('=SUM(');
    }
    /** Ctrl+1: the number format box in the panel. */
    focusFormat() {
        this.renderPanel();
        const box = this.panel.querySelector('.cp-format');
        box?.focus();
        box?.select();
    }
    // ---------------------------------------------------------------- tables: sort, filter, freeze
    /** Does a table start with a row of headers (text over numbers or structures)? */
    hasHeader(s, R) {
        if (s.filter && s.filter.range.r1 === R.r1)
            return true;
        if (R.r2 === R.r1)
            return false;
        let text = 0, other = 0;
        for (let c = R.c1; c <= R.c2; c++) {
            const v = s.values.get(keyOf(R.r1, c));
            if (s.cell(R.r1, c)?.structure)
                return false;
            if (typeof v === 'string' && v)
                text++;
            else if (v !== undefined && v !== null)
                other++;
        }
        if (!text || other)
            return false;
        // the row below holds something other than text somewhere, or this row is bold
        for (let c = R.c1; c <= R.c2; c++) {
            const v = s.values.get(keyOf(R.r1 + 1, c));
            if (s.cell(R.r1 + 1, c)?.structure || (v !== undefined && v !== null && typeof v !== 'string'))
                return true;
        }
        return !!s.styleAt(R.r1, R.c1)?.bold || s.colDefs.size > 0;
    }
    /** The table around the active cell: its rows of data (without headers) and columns. */
    tableAt(at) {
        const v = this.view;
        const s = v.sheet;
        // (the selection now, or one remembered from before)
        const { r, c } = (at ?? v.sel).active;
        const R = (at ?? v.sel).range;
        if (s.filter && inRange({ ...s.filter.range, r2: s.filterRows().r2 }, r, c)) {
            const rows = s.filterRows();
            // (as far as its last record with something in it, as for a table below)
            const data = { r1: rows.r1, c1: s.filter.range.c1, r2: rows.r2, c2: s.filter.range.c2 };
            const used = rows.r2 >= rows.r1 ? s.clipToValues(data) : null;
            return { data: { ...data, r2: used ? used.r2 : rows.r1 - 1 }, header: s.filter.range.r1 };
        }
        // the records of a formatted table in the rows asked about: under its header row, above its
        // Total Row (which is not sorted into them), and only as far as its last record with something
        // in it (a table formatted far past its records, even to the foot of the sheet, has only blank
        // rows below them, which stay where they are). A table with no records yet gives no rows of
        // data, but still its header row (for Freeze Header Row)
        const records = (t, rows) => {
            const r1 = Math.max(rows.r1, t.header ? t.range.r1 + 1 : t.range.r1);
            const r2 = Math.min(rows.r2, t.totals ? t.range.r2 - 1 : t.range.r2);
            const data = { r1, c1: t.range.c1, r2, c2: t.range.c2 };
            const used = r2 >= r1 ? s.clipToValues(data) : null;
            return { data: { ...data, r2: used ? used.r2 : r1 - 1 }, header: t.header && rows.r1 <= t.range.r1 ? t.range.r1 : null };
        };
        const own = s.tableAt(r, c);
        if (own && R.r1 === R.r2 && R.c1 === R.c2)
            return records(own, own.range);
        // (a selection running past the cells in use as far as its last filled cell; nothing to sort on a blank sheet)
        let region = R.r1 !== R.r2 || R.c1 !== R.c2 ? s.chartableIn(R) : s.currentRegion(r, c);
        if (!region || (region.r1 === region.r2 && region.c1 === region.c2 && !s.values.has(keyOf(r, c))))
            return null;
        // the table the block reaches into, wherever the selection started (a drag from below it)
        const tables = s.tables.filter((t) => rangesOverlap(t.range, region));
        if (tables.length > 1)
            return null;
        const t = tables[0];
        if (t && region.c1 >= t.range.c1 && region.c2 <= t.range.c2)
            return records(t, region);
        if (t?.totals && region.r1 <= t.range.r2 && region.r2 >= t.range.r2) {
            // a block wider than the table, as far as its Total Row: its rows above the Total Row, every
            // column of them, so each row keeps its cells beside the table; one reaching past the Total
            // Row would sort rows into the table and out of it (Excel refuses that too)
            if (region.r2 > t.range.r2 || region.r1 === t.range.r2)
                return null;
            region = { ...region, r2: t.range.r2 - 1 };
        }
        // (a block that starts at a table's top row has the table's header row, or none, as the table
        // says, not as the cells look: a header of years, or not bold, is still a header)
        const head = t && region.r1 === t.range.r1 ? !!t.header : this.hasHeader(s, region);
        return { data: { ...region, r1: head ? region.r1 + 1 : region.r1 }, header: head ? region.r1 : null };
    }
    async sort(descending) {
        const v = this.view;
        const s = v.sheet;
        const t = this.tableAt();
        if (t && t.data.r2 < t.data.r1) {
            this.host.flash('There are no rows of data to sort.');
            return;
        }
        if (!t || t.data.r2 <= t.data.r1) {
            this.host.flash('Click in a table (or select the rows) to sort it.');
            return;
        }
        const col = Math.min(Math.max(v.sel.active.c, t.data.c1), t.data.c2);
        // structures sort by their weight, which may still be being worked out
        if (this.columnHasStructures(s, col, t.data)) {
            this.book.recalc();
            await this.chem.settled();
            // (a failed engine gives every structure an error: sorted by those, the rows would only be shuffled)
            const why = this.chem.failure();
            if (why) {
                this.host.flash(`${why} The rows were not sorted, because the structures' weights could not be calculated.`, 10000);
                return;
            }
        }
        // (the sheet may have changed meanwhile: the sort is of the sheet it was asked on)
        if (!this.editSheet(s, descending ? 'Sort Largest to Smallest' : 'Sort Smallest to Largest', (sh) => sh.sort(t.data, [{ col, descending }])))
            return;
        const what = s.cell(t.data.r1, col)?.structure ? ' (structures by molecular weight)' : '';
        this.host.flash(`Sorted ${t.data.r2 - t.data.r1 + 1} rows by column ${colName(col)}${what}.`);
    }
    columnHasStructures(s, col, R) {
        for (let r = R.r1; r <= Math.min(R.r2, s.lastRow); r++)
            if (s.cell(r, col)?.structure)
                return true;
        return false;
    }
    toggleFilter() {
        const v = this.view;
        const s = v.sheet;
        if (s.filter) {
            // (a table keeps its filter buttons, as Excel makes tables: the file says the filter is off)
            this.edit('Filter Off', (sh) => sh.setFilter(null));
            this.host.flash('Filter off: the rows it hid show again.');
            return;
        }
        const { r, c } = v.sel.active;
        const R = v.sel.range;
        // (a selection running past the cells in use as far as its last filled cell; nothing to filter on a blank sheet)
        let region = R.r1 !== R.r2 || R.c1 !== R.c2 ? s.chartableIn(R) : s.currentRegion(r, c);
        if (!region || (region.r1 === region.r2 && !s.values.has(keyOf(r, c)))) {
            this.host.flash('Click in a table to filter it.');
            return;
        }
        // a table without a header row gets its filter buttons on the first row anyway (as in Excel)
        region = { ...region };
        this.edit('Filter', (sh) => { sh.setFilter({ range: region, conditions: {} }); sh.setTableButtons(region, true); });
        this.host.flash('Filter on: use the buttons in the header row to choose which rows show.');
    }
    /** Make sure there is a filter covering a column (turning one on for the table there). */
    ensureFilter(col) {
        const v = this.view;
        const s = v.sheet;
        if (s.filter && col >= s.filter.range.c1 && col <= s.filter.range.c2)
            return true;
        const region = s.currentRegion(v.sel.active.r, col);
        if (region.r1 === region.r2 && !s.values.has(keyOf(v.sel.active.r, col))) {
            this.host.flash('Click in a table to filter it.');
            return false;
        }
        this.edit('Filter', (sh) => { sh.setFilter({ range: region, conditions: {} }); sh.setTableButtons(region, true); });
        return true;
    }
    /** Apply a condition once its answers are in (properties and substructure matches come from the engine). */
    async setCondition(col, cond) {
        const s = this.view.sheet;
        if (!s.filter)
            return;
        if (cond) {
            this.book.recalc();
            const rows = s.filterRows();
            for (let r = rows.r1; r <= rows.r2; r++)
                s.passes(r, col, cond);
            if (this.chem.busy)
                this.host.flash('Finding which rows match…', 2000);
            await this.chem.settled();
            if (this.view.sheet !== s || !this.book)
                return;
            this.book.recalc();
        }
        if (this.view.sheet !== s)
            return;
        this.edit(cond ? 'Filter' : 'Clear Filter', (sh) => sh.setCondition(col, cond));
        const rows = s.filterRows();
        if (rows && cond) {
            let shown = 0;
            for (let r = rows.r1; r <= rows.r2; r++)
                if (!s.hiddenRows.has(r))
                    shown++;
            // rows this search could not tell (the engine's reason, if it gave one, as a sentence of its own)
            let untold = 0;
            if (cond.kind === 'substructure')
                for (let r = rows.r1; r <= rows.r2; r++)
                    if (s.passes(r, col, cond) === null)
                        untold++;
            const total = `${shown} of ${rows.r2 - rows.r1 + 1} rows show.`;
            if (untold) {
                const why = cond.kind === 'substructure' ? this.chem.substructureError(cond.query)?.trim() : undefined;
                const reason = why ? ` ${why}${/[.!?]$/.test(why) ? '' : '.'}` : '';
                this.host.flash(`${total} ${untold === 1 ? '1 structure' : `${untold} structures`} couldn't be searched, so ${untold === 1 ? 'its row still shows' : 'their rows still show'}.${reason}`, 8000);
            }
            else
                this.host.flash(total);
        }
    }
    filterByStructure(col) {
        const s = this.view.sheet;
        if (!this.ensureFilter(col))
            return;
        const rows = s.filterRows();
        if (!this.columnHasStructures(s, col, { r1: rows.r1, c1: col, r2: rows.r2, c2: col })) {
            this.host.flash(`Column ${colName(col)} has no structures to search. Click in the column of structures first.`, 6000);
            return;
        }
        const old = s.filter.conditions[col];
        this.host.editStructure(old?.kind === 'substructure' ? old.query : null, `Draw the part to look for in column ${colName(col)}`, (c) => {
            if (!c)
                return;
            if (!c.atoms.length) {
                void this.setCondition(col, null);
                return;
            }
            void this.setCondition(col, { kind: 'substructure', query: c });
        });
    }
    freezeHeader() {
        const v = this.view;
        const s = v.sheet;
        if (s.frozen.rows) {
            const back = v.keepPlaceForFreeze(0, s.frozen.cols);
            this.edit('Unfreeze', (sh) => sh.setFrozen(0, sh.frozen.cols, 0, sh.frozen.left ?? 0));
            back();
            return;
        }
        const t = this.tableAt();
        const rows = t?.header !== null && t?.header !== undefined ? t.header + 1 : Math.max(1, v.sel.active.r);
        // (as Freeze Panes: on a sheet scrolled down, from the top row in view)
        const vt = v.viewTopLeft().r;
        const top = rows > vt ? vt : 0;
        if (!v.roomToFreeze(rows, s.frozen.cols, top, s.frozen.left ?? 0)) {
            this.host.flash(`Freezing rows ${top + 1}–${rows} would fill the window with frozen rows. Try Split, or Freeze Top Row, instead.`, 8000);
            return;
        }
        const place = v.keepPlaceForFreeze(rows, s.frozen.cols);
        this.edit('Freeze Header Row', (sh) => { sh.setSplit(null); sh.setFrozen(rows, sh.frozen.cols, top, sh.frozen.left ?? 0); });
        place();
        this.host.flash(rows - top === 1 ? `Row ${rows} stays in view as you scroll.` : `Rows ${top + 1}–${rows} stay in view as you scroll.`);
    }
    // ---------------------------------------------------------------- the filter button on a header
    filterMenu(col, at) {
        const s = this.view.sheet;
        const f = s.filter;
        if (!f)
            return;
        dismissPopupMenu();
        const m = document.createElement('div');
        m.className = 'menu popup-menu filter-menu';
        m.setAttribute('role', 'dialog');
        m.setAttribute('aria-label', `Filter column ${colName(col)}`);
        const rows = s.filterRows();
        const cond = f.conditions[col];
        const btn = (label, fn, cls = '') => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            if (cls)
                b.className = cls;
            b.addEventListener('click', () => { m.remove(); fn(); });
            return b;
        };
        m.append(btn('Sort Smallest to Largest', () => { this.view.selectCell(rows.r1, col); void this.sort(false); }), btn('Sort Largest to Smallest', () => { this.view.selectCell(rows.r1, col); void this.sort(true); }), document.createElement('hr'));
        const structures = this.columnHasStructures(s, col, { r1: rows.r1, c1: col, r2: rows.r2, c2: col });
        if (structures) {
            m.append(btn(cond?.kind === 'substructure' ? 'Change the part searched for…' : 'Rows whose structure contains…', () => this.filterByStructure(col)));
        }
        // a test on the value: MW < 500
        const test = document.createElement('div');
        test.className = 'fm-test';
        const op = document.createElement('select');
        for (const [v, l] of [['<', 'less than'], ['<=', 'at most'], ['>', 'more than'], ['>=', 'at least'], ['=', 'equal to'], ['<>', 'not equal to'], ['contains', 'containing']])
            op.add(new Option(l, v));
        const val = document.createElement('input');
        val.type = 'text';
        val.size = 8;
        val.setAttribute('aria-label', 'Value');
        if (cond?.kind === 'compare') {
            op.value = cond.op;
            val.value = String(cond.value);
        }
        if (cond?.kind === 'contains') {
            op.value = 'contains';
            val.value = cond.text;
        }
        const go = document.createElement('button');
        go.type = 'button';
        go.textContent = 'Show';
        const apply = () => {
            const text = val.value.trim();
            if (!text)
                return;
            const n = Number(text);
            const condition = op.value === 'contains' ? { kind: 'contains', text }
                : { kind: 'compare', op: op.value, value: Number.isFinite(n) ? n : text };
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
        val.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') {
            e.preventDefault();
            apply();
        } });
        const lab = document.createElement('span');
        lab.textContent = 'Rows with values';
        test.append(lab, op, val, go);
        m.append(test);
        // the values in the column, to tick
        if (!structures) {
            const seen = new Map();
            for (let r = rows.r1; r <= rows.r2; r++) {
                const t = s.shownText(r, col);
                seen.set(t, (seen.get(t) ?? 0) + 1);
            }
            const list = document.createElement('div');
            list.className = 'fm-values';
            const allowed = cond?.kind === 'values' ? new Set(cond.allowed) : null;
            const boxes = [];
            const everyValue = [...seen.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, undefined, { numeric: true })));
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
        if (cond)
            m.append(document.createElement('hr'), btn(`Clear the filter from column ${colName(col)}`, () => void this.setCondition(col, null)));
        m.addEventListener('keydown', (e) => e.stopPropagation());
        document.body.append(m);
        m.style.left = `${Math.max(4, Math.min(at.x, innerWidth - m.offsetWidth - 4))}px`;
        m.style.top = `${Math.max(4, Math.min(at.y, innerHeight - m.offsetHeight - 4))}px`;
        const close = (e) => {
            if (e instanceof KeyboardEvent && e.key !== 'Escape')
                return;
            if (e instanceof PointerEvent && m.contains(e.target))
                return;
            m.remove();
            document.removeEventListener('pointerdown', close, true);
            document.removeEventListener('keydown', close, true);
        };
        setTimeout(() => { document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', close, true); });
        val.focus();
    }
    // ---------------------------------------------------------------- chemistry
    /** Open the drawing tools on a cell's structure (or a new one). */
    drawStructure(r, c) {
        const v = this.view;
        const s = v.sheet;
        const wb = this.book;
        if (!s || !wb)
            return;
        v.commitEdit();
        const m = s.mergeAt(r, c);
        if (m) {
            r = m.r1;
            c = m.c1;
        }
        const cell = s.cell(r, c);
        // (only the rows a property column works out: its header and the cells above it are ordinary cells)
        const calculated = !cell?.structure && !!s.defAt(r, c);
        // (nor in a cell an array formula spilled into: a drawing there would block the array, #SPILL!)
        const spill = cell?.input || cell?.structure ? null : s.spillAt(r, c);
        if (spill && !spill.blocked) {
            this.host.flash(`${cellName(r, c)} holds part of an array from ${cellName(spill.row, spill.col)}: change the formula there, or draw in another cell.`, 6000);
            return;
        }
        if (!cell?.structure && (cell?.input || calculated)) {
            this.host.flash(`${cellName(r, c)} holds ${calculated ? 'a calculated value' : 'text or a number'}: press Delete first to draw a structure there.`, 6000);
            return;
        }
        this.host.editStructure(cell?.structure?.contents ?? null, `Structure in ${cellName(r, c)}${wb.sheets.length > 1 ? ` (${s.name})` : ''}`, (contents) => {
            // (nor on a sheet deleted while the drawing window was open)
            if (!contents || this.book !== wb || !wb.sheets.includes(s))
                return;
            // (OK with the drawing unchanged changes nothing: a structure read from a file keeps the
            // record it was read from, one that couldn't be drawn included)
            const was = s.cell(r, c)?.structure;
            if (!(was && was === cell?.structure && structurePrint(contents) === structurePrint(was.contents))) {
                wb.edit(cell?.structure ? 'Change Structure' : 'Draw Structure', () => s.setStructure(r, c, isBlankDrawing(contents) ? null : contents), { sheet: s, sel: { r1: r, c1: c, r2: r, c2: c } });
            }
            v.selectCell(r, c);
            v.focus();
        });
    }
    /**
     * Structure from Name or SMILES: with text cells selected, each name (or SMILES) is drawn in a
     * new column to the right; otherwise a box asks for one, drawn in the active cell.
     */
    async structureFromName() {
        const v = this.view;
        const s = v.sheet;
        const wb = this.book;
        const style = wb.drawingStyle;
        const R = s.clip(v.sel.range) ?? v.sel.range;
        const texts = [];
        if (R.c1 === R.c2) {
            for (let r = R.r1; r <= Math.min(R.r2, s.lastRow); r++) {
                const val = s.values.get(keyOf(r, R.c1));
                if (typeof val === 'string' && val.trim() && !s.cell(r, R.c1)?.structure)
                    texts.push({ r, c: R.c1, text: clipboardChemistryText(val) });
            }
        }
        if (texts.length) {
            // (the structures go in a column of their own beside the names: not when that pushes cells off the sheet)
            if (R.c1 + 1 >= MAX_COLS || s.insertLosesData('col', R.c1 + 1, 1)) {
                this.host.flash(SHIFT_OFF_SHEET, 8000);
                return;
            }
            // a header (a word over names) is left alone when the column has several names
            this.host.flash(`Reading ${texts.length} name${texts.length > 1 ? 's' : ''}…`, 30000);
            const got = [];
            const missed = [];
            // (what reading them said, each once: a 3D structure laid flat; and the atom lists read as their
            // first element, added up over the cells)
            const said = new Set(), query = {};
            for (const t of texts) {
                const res = await this.host.toStructure(t.text, style);
                if ('error' in res)
                    missed.push(t.text);
                else {
                    got.push({ r: t.r, contents: res.contents });
                    noteInto(said, query, res);
                }
            }
            const notes = notesOf(said, query);
            if (!got.length) {
                this.host.flash(`None of these could be read as names or SMILES: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? '…' : ''}`, 9000);
                return;
            }
            const col = R.c1 + 1;
            // (the names may have moved meanwhile, by a sort or a row put in above them, or been typed
            // over: the structures are put beside them only while each row still holds its name. Typing
            // still open in the sheet goes in first, as the edit below would put it in)
            if (wb === this.book && s === v.sheet)
                v.commitEdit();
            const moved = texts.some((t) => {
                const value = s.values.get(keyOf(t.r, t.c));
                return !!s.cell(t.r, t.c)?.structure || typeof value !== 'string' || clipboardChemistryText(value) !== t.text;
            });
            if (moved) {
                this.host.flash('The names changed while they were being read, so no structures were drawn. Select the names and try again.', 8000);
                return;
            }
            // into the sheet the names were read from, even when another tab or sheet shows by now
            const wrote = this.editSheet(s, 'Structures from Names', (sh) => {
                sh.insertCols(col, 1);
                for (const g of got)
                    sh.setStructure(g.r, col, g.contents);
                sh.setColWidth(col, 150);
                const head = R.r1 > 0 && !texts.some((t) => t.r === R.r1 - 1) ? R.r1 - 1 : -1;
                const above = head >= 0 ? sh.values.get(keyOf(head, R.c1)) : undefined;
                if (head >= 0 && typeof above === 'string' && !sh.cell(head, col))
                    sh.setInput(head, col, 'Structure');
            }, R);
            if (!wrote)
                return;
            this.host.flash(`Drew ${got.length} structure${got.length > 1 ? 's' : ''} in column ${colName(col)}.${missed.length ? ` Not read: ${missed.slice(0, 4).join(', ')}${missed.length > 4 ? '…' : '.'}` : ''}${notes.length ? ` Note: ${notes.join(' ')}` : ''}`, missed.length || notes.length ? 9000 : 4000);
            return;
        }
        const { r, c } = v.sel.active;
        const got = await askStructureFromName({
            toStructure: (t, st) => this.host.toStructure(t, st), style, flash: (m, ms) => this.host.flash(m, ms), ms: 9000,
            ok: 'Draw', where: `Draws the structure in ${cellName(r, c)}. Names are read on this computer (OPSIN): systematic names and many common ones such as caffeine. CAS RNs are looked up on PubChem.`,
        });
        if (!got)
            return;
        if (!this.editSheet(s, 'Structure from Name', (sh) => sh.setStructure(r, c, got.contents), { r1: r, c1: c, r2: r, c2: c }))
            return;
        if (got.notes.length)
            this.host.flash('Note: ' + got.notes.join(' '), 9000);
    }
    /**
     * A SMILES or name typed into a column headed "Structure" (a reagent table's) is drawn there,
     * in place of the text; elsewhere, text that is valid SMILES is (Settings ▸ Preferences ▸
     * Spreadsheets). Text that can't be read stays as it was typed.
     */
    async typedStructure(r, c, text) {
        const s = this.view.sheet, wb = this.book;
        if (!s || !wb)
            return;
        const head = s.values.get(keyOf(0, c));
        const inColumn = r > 0 && typeof head === 'string' && /^structures?$/i.test(head.trim()) && !(/\s/.test(text) && !/[a-z]{3}/i.test(text));
        if (!inColumn && !smilesCandidate(text))
            return;
        if (s.colDefs.has(c) && r >= s.colDefs.get(c).firstRow)
            return;
        const res = await this.host.toStructure(text, wb.drawingStyle, !inColumn);
        // still the same text in the same cell (nothing typed over it meanwhile)
        if ('error' in res || this.book !== wb || (() => { const v = s.values.get(keyOf(r, c)); return typeof v !== 'string' || clipboardChemistryText(v) !== text; })() || s.cell(r, c)?.structure)
            return;
        // not through edit(): that would end typing begun in the next cell meanwhile
        wb.edit('Structure from Typing', () => s.setStructure(r, c, res.contents), this.view.place());
        this.view.refresh();
        this.host.changed();
        // (what the drawing leaves out of a CXSMILES, or what a name reader noted)
        if (res.notes.length)
            this.host.flash('Note: ' + res.notes.join(' '), 9000);
    }
    /** SMILES pasted as text (from Excel, a paper or a web page) is drawn in its cells, as one step that Undo takes back to the text. */
    async pastedSmiles(s, R) {
        const wb = this.book;
        if (!wb || !smilesPrefs.draw)
            return;
        const texts = [];
        let more = false;
        scan: for (let r = R.r1; r <= Math.min(R.r2, s.lastRow); r++) {
            for (let c = R.c1; c <= Math.min(R.c2, s.lastCol); c++) {
                const cell = s.cell(r, c);
                if (cell?.structure || !cell?.input || (s.colDefs.has(c) && r >= s.colDefs.get(c).firstRow))
                    continue;
                if (!smilesCandidate(cell.input))
                    continue;
                // (only the first 500 are drawn: the others stay as text)
                if (texts.length >= PASTED_SMILES_MAX) {
                    more = true;
                    break scan;
                }
                texts.push({ r, c, text: cell.input });
            }
        }
        if (!texts.length)
            return;
        if (more)
            this.host.flash(`${PASTED_SMILES_MAX} SMILES strings are being drawn; the rest stay as text. Paste them again, in parts, to draw them.`, 8000);
        const got = [];
        const said = new Set(), query = {};
        for (const t of texts) {
            const res = await this.host.toStructure(t.text, wb.drawingStyle, true);
            if (!('error' in res)) {
                got.push({ ...t, contents: res.contents });
                noteInto(said, query, res);
            }
        }
        const notes = notesOf(said, query);
        // only cells that still hold the text pasted (and only if the sheet is still there)
        const still = got.filter((g) => this.book === wb && s.cell(g.r, g.c)?.input === g.text && !s.cell(g.r, g.c)?.structure);
        if (!still.length)
            return;
        if (!this.editSheet(s, still.length > 1 ? 'Structures from SMILES' : 'Structure from SMILES', () => { for (const g of still)
            s.setStructure(g.r, g.c, g.contents); }, undefined, true))
            return;
        // (each note once, however many cells it came from; the atom lists added up)
        if (notes.length)
            this.host.flash('Note: ' + notes.join(' '), 9000);
    }
    /** Edit > Paste Special > Paste SMILES: a SMILES string, molfile or name drawn as a structure in the active cell. */
    async structureFromText(text) {
        const v = this.view;
        const s = v.sheet;
        const wb = this.book;
        if (!s || !wb)
            return;
        v.commitEdit();
        const m = s.mergeAt(v.sel.active.r, v.sel.active.c);
        const r = m?.r1 ?? v.sel.active.r, c = m?.c1 ?? v.sel.active.c;
        if (s.colDefs.has(c) && r >= s.colDefs.get(c).firstRow) {
            this.host.flash('This column calculates a property: put structures in the column of structures.');
            return;
        }
        const res = await this.host.toStructure(text, wb.drawingStyle);
        if ('error' in res) {
            this.host.flash(res.error, 9000);
            return;
        }
        // (the sheet may have changed during the look-up: the structure goes where it was asked for)
        if (!this.editSheet(s, 'Paste Structure', (sh) => sh.setStructure(r, c, res.contents), { r1: r, c1: c, r2: r, c2: c }, true))
            return;
        if (res.notes.length)
            this.host.flash('Note: ' + res.notes.join(' '), 9000);
    }
    /** The structure in the active cell, if it holds one. */
    /**
     * The Assistant: the selected cells as tab-separated text (structures as SMILES, as a copy
     * gives Excel), with the address of the first cell; null for a single empty cell. At most
     * 2000 cells.
     */
    selectedCellsText() {
        const v = this.view;
        const s = v.sheet;
        if (!s)
            return null;
        const sel = growToMerges(s, v.sel.range);
        const R = s.clip(sel) ?? { r1: sel.r1, c1: sel.c1, r2: sel.r1, c2: sel.c1 };
        const rows = [];
        let n = 0;
        for (let r = R.r1; r <= R.r2 && n < 2000; r++) {
            if (s.hiddenRows.has(r))
                continue;
            const line = [];
            // (a value standing in for a chemistry result the engine couldn't work out, such as IFERROR's 0, goes as its error)
            for (let c = R.c1; c <= R.c2 && n < 2000; c++, n++) {
                const failed = s.chemistryFailureAt(keyOf(r, c));
                line.push(failed ? failed.code : this.cellText(s, r, c));
            }
            rows.push(line);
        }
        const text = toDelimited(rows, '\t').trim();
        return text ? { at: `${cellName(R.r1, R.c1)}${R.r1 === R.r2 && R.c1 === R.c2 ? '' : ':' + cellName(R.r2, R.c2)}`, text } : null;
    }
    activeStructure() {
        const s = this.view.sheet;
        if (!s)
            return null;
        const { r, c } = this.view.sel.active;
        const m = s.mergeAt(r, c);
        return s.cell(m?.r1 ?? r, m?.c1 ?? c)?.structure?.contents ?? null;
    }
    /**
     * A molecule the chemistry engine reads (#BUSY! while it works), waited for. Undefined after saying
     * that the engine has failed, which it does at once, with the engine's own words, not after a wait.
     */
    async readByEngine(ask) {
        const down = () => { const why = this.chem.failure(); if (why)
            this.host.flash(why, 10000); return !!why; };
        if (down())
            return undefined;
        let m = ask();
        if (m && isError(m) && m.code === '#BUSY!') {
            // (a slow engine is waited for, not given up on: a failed one answers every question with its error)
            this.host.flash('Calculating the pattern…', 2000);
            await this.chem.settled();
            if (down())
                return undefined;
            m = ask();
        }
        return m;
    }
    /**
     * Insert > Sheet > Isotope Pattern…: a table of an ion's isotope peaks (calculated, with columns for the
     * peaks found and their error in ppm) and a chart of them as a mass spectrum.
     */
    async isotopePattern() {
        const v = this.view;
        const s = v.sheet;
        if (!s)
            return;
        const { r, c } = v.sel.active;
        const here = s.cell(r, c)?.structure || (typeof s.value(r, c) === 'string' && s.value(r, c) !== '') ? cellName(r, c) : '';
        const got = await ask('Isotope Pattern', [
            { name: 'source', label: 'Compound', value: here, placeholder: 'Formula, such as C10H12N2O' },
            { name: 'ion', label: 'Ion', value: '[M+H]+', suggestions: COMMON_ADDUCTS },
            { name: 'min', label: 'Minimum peak abundance', value: '0.5', type: 'number', unit: '%', help: 'The minimum peak abundance is relative to the tallest peak.' },
            { name: 'found', label: 'Columns for the peaks found, with the error in ppm', value: 'true', type: 'checkbox' },
            { name: 'chart', label: 'Chart', value: 'mirror', options: ISOTOPE_CHARTS },
        ], { ok: 'Insert', note: 'Enter a cell containing a structure, SMILES, or formula, or type a formula or SMILES directly (text that resembles a cell reference, such as C10, is read as a formula unless that cell is non-empty; use $C$10 for the cell). Masses and abundances update automatically (ISOMZ, ISOABUND) when the structure changes; the peak list reflects the current compound. Enter measured peaks in the Found columns.' });
        if (!got)
            return;
        // (a formula with real subscripts, C₁₀H₁₂N₂O as the messages write it, is the same formula)
        const text = got.source.trim().replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));
        if (!text) {
            this.host.flash('Enter a compound: a cell such as B2, or a formula such as C₁₀H₁₂N₂O.', 6000);
            return;
        }
        // (a cell counts as filled only with a structure or text, or a formula still being worked out:
        // a number or another error is no compound)
        const cellRef = isotopeCell(text, (rr, cc) => holdsCompound(s.value(rr, cc), !!s.cell(rr, cc)?.structure));
        let source, compound, iso = null;
        if (cellRef) {
            const ref = `$${cellRef[1].toUpperCase()}$${Number(cellRef[2])}`;
            const rr = Number(cellRef[2]) - 1, cc = colIndex(cellRef[1].toUpperCase());
            let val = s.value(rr, cc);
            // a formula still being worked out (=FORMULA(A1) while the engine answers): wait for its value
            if (isError(val) && val.code === '#BUSY!') {
                await this.chem.settled();
                val = s.value(rr, cc);
                if (isError(val) && val.code === '#BUSY!') {
                    this.book?.recalc();
                    await this.chem.settled();
                    val = s.value(rr, cc);
                }
            }
            source = ref;
            // (a drawn structure's value is its SMILES, which can look like a formula, C1NO1: #373)
            if (typeof val === 'string' && !s.cell(rr, cc)?.structure && readsAsFormula(val, anyElement)) {
                compound = `=${ref}`;
                iso = { formula: val };
            }
            else {
                compound = `=FORMULA(${ref})`;
                // the structure's formula, to know how many peaks to list
                const cell = s.cell(rr, cc);
                const ask1 = () => (cell?.structure ? this.chem.structure(cell.structure) : typeof val === 'string' && val ? this.chem.smiles(val) : null);
                const m = await this.readByEngine(ask1);
                if (m === undefined)
                    return;
                if (!m || isError(m)) {
                    this.host.flash(`${text} has no structure, SMILES or formula the isotope pattern can read.`, 6000);
                    return;
                }
                iso = { mol: m };
            }
        }
        else if (noAtoms(text)) {
            this.host.flash(`"${text}" has no atoms.`, 6000);
            return;
        }
        else if (readsAsFormula(text, anyElement)) {
            // (any element: TcO2 is a formula, and is then told it has no isotope pattern. Typed here: the
            // table's own Compound cell holds it, and the peaks read that cell, so editing it changes them)
            source = '';
            compound = text;
            iso = { formula: text };
        }
        else {
            // SMILES typed here (C1NO1), read as ISOMZ("C1NO1") reads it (#373)
            const ask1 = () => this.chem.smiles(text);
            const m = await this.readByEngine(ask1);
            if (m === undefined)
                return;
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
        if (isError(peaks)) {
            this.host.flash(peaks.detail || 'The isotope pattern couldn\'t be calculated.', 8000);
            return;
        }
        // to the right of the table the active cell is in, where the cells are empty
        const region = s.currentRegion(r, c);
        const found = got.found === 'true';
        const width = 3 + (found ? 3 : 0) + (found && got.chart === 'mirror' ? 1 : 0), height = 4 + peaks.length;
        let col = region.c2 + 2;
        const fits = (c0) => fitsOnSheet({ r1: region.r1, c1: c0, r2: region.r1 + height - 1, c2: c0 + width - 1 });
        const free = (c0) => {
            for (let rr = region.r1; rr < region.r1 + height; rr++)
                for (let cc = c0; cc < c0 + width; cc++)
                    if (s.cell(rr, cc)?.input || s.cell(rr, cc)?.structure)
                        return false;
            return true;
        };
        while (fits(col) && !free(col))
            col++;
        if (!fits(col)) {
            this.host.flash('The isotope pattern does not fit to the right of these cells: move the structure further up or to the left.', 8000);
            return;
        }
        const t = isotopeTable({ sheet: s.name, at: { row: region.r1, col }, source, compound, compoundStyle: source ? undefined : { chem: readsAsFormula(text) }, ion, peaks, found, chart: got.chart });
        // the sheet it was asked on, even if another is showing now (the chemistry engine may have
        // taken a while): the free cells were found there
        const shown = v.sheet === s;
        // (clear of the charts on that sheet, placed by its own row heights and the column widths the
        // table is about to set, as the chart will stand once it is in)
        const chart = t.chart ? v.clearOfCharts(t.chart, s, t.widths) : null;
        const range = { r1: region.r1, c1: col, r2: region.r1 + t.rows - 1, c2: col + t.cols - 1 };
        if (!fitsOnSheet(range)) {
            this.host.flash('The isotope pattern does not fit on the sheet.', 8000);
            return;
        }
        const fill = (sh) => {
            for (const x of t.cells) {
                if (x.input)
                    sh.setInput(x.row, x.col, x.input);
                if (x.style)
                    sh.patchStyle({ r1: x.row, c1: x.col, r2: x.row, c2: x.col }, x.style);
            }
            for (const [cc, w] of t.widths)
                sh.setColWidth(cc, w);
            if (chart)
                sh.setCharts([...sh.charts, chart]);
        };
        if (shown)
            this.edit('Insert Isotope Pattern', fill, () => range);
        else if (!this.editSheet(s, 'Insert Isotope Pattern', fill, range))
            return;
        if (chart && shown)
            v.pickChart(chart.id);
        this.host.flash(found ? 'Enter your measured m/z and intensity values in the Found columns; the chart and ppm errors update automatically. The listed peaks remain fixed if the structure changes.' : 'You can edit the ion in its cell; the masses and abundances update automatically. The listed peaks remain fixed if the structure changes.', 8000);
    }
    /** Chemistry > Insert Property Column…: pick properties to work out from a column of structures. */
    async propertyColumns(choice) {
        const v = this.view;
        const s = v.sheet;
        const { r, c } = v.sel.active;
        const region = s.currentRegion(r, c);
        if (!choice) {
            const cols = structureColumns(s, region);
            if (!cols.length) {
                this.host.flash(SHEET_REASONS['property-column'], 8000);
                return;
            }
            const got = await askProperties({ columns: cols, col: cols.some((x) => x.col === c) ? c : cols[0].col, hammett: this.hammettSetup(s, region) });
            if (!got)
                return;
            choice = got;
        }
        this.insertPropertyColumns(s, choice.col, choice.props, region, choice.hammett);
    }
    /** The Hammett section of Insert Property Columns: the reference positions a column's structures offer, and a picture of one marked up. */
    hammettSetup(s, region) {
        const structures = (col) => {
            const out = [];
            for (let r = region.r1; r <= Math.min(region.r2, region.r1 + 500); r++) {
                const st = s.cell(r, col)?.structure;
                if (st)
                    out.push(st);
            }
            return out;
        };
        const ORDER = ['wavy', 'star', 'numbered'];
        const rank = (ref) => (ORDER.includes(ref) ? ORDER.indexOf(ref) : 2 + Number(ref) / 100);
        return {
            refs: (col) => {
                const used = new Map();
                for (const st of structures(col))
                    for (const ref of attachRefs(this.pictures.doc(st)).keys())
                        used.set(ref, (used.get(ref) ?? 0) + 1);
                return [...used].sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0])).map(([value]) => ({ value, label: refLabel(value) }));
            },
            look: (col, ref, w, h) => {
                const sts = structures(col);
                if (!sts.length)
                    return { picture: null, note: 'In SMILES, write the reference position as * on a ring carbon, e.g. *c1ccc(OC)cc1.' };
                let once = 0, several = 0;
                let onRing = null;
                for (const st of sts) {
                    const d = this.pictures.doc(st), n = refAtoms(d, ref).length;
                    if (n === 1)
                        once++;
                    if (n > 1)
                        several++;
                    if (!onRing && n && refMarks(d, ref))
                        onRing = st;
                }
                const n = sts.length, none = n - once - several, name = refLabel(ref).replace(/^\S+ /, '').toLowerCase();
                let note = once === n ? (n === 1 ? 'Found in the structure.' : `Found once in each of the ${n} structures.`)
                    : once || several ? `Found once in ${once} of the ${n} structures${none ? `; ${none} ${none === 1 ? 'has' : 'have'} none and will show #N/A` : ''}${several ? `; ${several} ${several === 1 ? 'has' : 'have'} more than one and will show #N/A` : ''}.`
                        : `None of the structures has a ${name} attachment point yet: right-click a ring carbon and choose Attachment Point.`;
                if (once + several && !onRing)
                    note += ' It must be attached directly to a benzene ring carbon.';
                const fit = onRing && this.pictures.fitted(onRing, w, h);
                const m = fit && refMarks(fit.doc, ref);
                if (!fit || !m)
                    return { picture: null, note };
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
    insertPropertyColumns(s, col, props, region, hammett) {
        // the first row of data: the first structure (or SMILES) in the column; the row above it is the header
        let first = -1;
        for (let r = region.r1; r <= region.r2; r++) {
            const v = s.values.get(keyOf(r, col));
            if (s.cell(r, col)?.structure || (typeof v === 'string' && r > region.r1)) {
                first = r;
                break;
            }
            if (typeof v === 'string' && v && r === region.r1 && !this.hasHeader(s, region) && region.r2 === region.r1) {
                first = r;
                break;
            }
        }
        if (first < 0)
            first = region.r1 + (this.hasHeader(s, region) ? 1 : 0);
        const header = first > 0 ? first - 1 : -1;
        const at = region.c2 + 1;
        const ref = cellName(first, col);
        const headStyle = header >= 0 ? s.styleAt(header, col) : undefined;
        const hm = hammett?.columns ?? [];
        const count = props.length + hm.length;
        if (!count)
            return;
        if (at + count > MAX_COLS || s.insertLosesData('col', at, count)) {
            this.host.flash(SHIFT_OFF_SHEET, 8000);
            return;
        }
        this.edit(count > 1 ? 'Insert Property Columns' : 'Insert Property Column', (sh) => {
            sh.insertCols(at, count);
            props.forEach((p, i) => {
                const def = PROPERTIES[p.name];
                const target = at + i;
                const extra = p.name === 'HRMS' && p.adduct && p.adduct !== '[M+H]+' ? `,"${p.adduct.replace(/"/g, '""')}"`
                    : p.name === 'DUPLICATE' ? `,$${colName(col)}:$${colName(col)}` : '';
                const style = {};
                if (def.format !== 'General')
                    style.numFmt = def.format;
                if (def.chem)
                    style.chem = true;
                sh.setColDef(target, { formula: `=${p.name}(${ref}${extra})`, firstRow: first, style: Object.keys(style).length ? style : undefined });
                if (header >= 0 && !sh.cell(header, target)?.input) {
                    sh.setInput(header, target, p.name === 'HRMS' ? `${p.adduct ?? '[M+H]+'} m/z` : def.label);
                    if (headStyle)
                        sh.patchStyle({ r1: header, c1: target, r2: header, c2: target }, { bold: headStyle.bold, fill: headStyle.fill, align: headStyle.align, borders: headStyle.borders });
                }
                sh.setColWidth(target, p.name === 'SMILES' ? 220 : p.name === 'INCHIKEY' ? 200 : p.name === 'FORMULA' || p.name === 'DUPLICATE' ? 96 : 80);
            });
            // Hammett constants, counted from the reference position picked
            hm.forEach((what, i) => {
                const target = at + props.length + i;
                const extra = hammett.orthoSp && what !== 'group' ? ',"ortho=sp"' : '';
                sh.setColDef(target, { formula: `=HAMMETT(${ref},"${what}","${hammett.ref.replace(/"/g, '""')}"${extra})`, firstRow: first, style: what === 'group' ? { chem: true } : { numFmt: '0.00' } });
                if (header >= 0 && !sh.cell(header, target)?.input) {
                    sh.setInput(header, target, HAMMETT_HEADS[what]);
                    const italic = what === 'F' || what === 'R' ? true : headStyle?.italic;
                    if (headStyle || italic)
                        sh.patchStyle({ r1: header, c1: target, r2: header, c2: target }, { bold: headStyle?.bold, fill: headStyle?.fill, align: headStyle?.align, borders: headStyle?.borders, italic });
                }
                sh.setColWidth(target, what === 'group' ? 96 : 64);
            });
        });
        const names = [...props.map((p) => PROPERTIES[p.name].label), ...hm.map((w) => HAMMETT_HEADS[w])];
        this.host.flash(`Added ${names.join(', ')}. Type over any value to replace it; Reset to Calculated restores it.`, 6000);
    }
    /**
     * A new sheet laid out as a reagent table: each reagent's structure gives its MW, and its
     * equivalents give its amount from the limiting reagent's (row 2), as mass and, with a density
     * or concentration, volume. Every worked-out value can be typed over.
     */
    reagentTable() {
        const wb = this.book;
        const v = this.view;
        if (!wb)
            return;
        v.commitEdit();
        const names = new Set(wb.sheets.map((x) => x.name.toLowerCase()));
        let name = 'Reagents';
        for (let i = 2; names.has(name.toLowerCase()); i++)
            name = `Reagents ${i}`;
        const s = wb.edit('Reagent Table', () => {
            const sh = wb.addSheet(name, wb.active + 1);
            fillReagentTable(sh, unitPrefs.place);
            return sh;
        }, v.place());
        v.goSheet(wb.sheets.indexOf(s));
        this.host.flash('Reagent table: enter the limiting reagent\'s mmol in E2, then each reagent\'s structure (draw or type SMILES) and equivalents. MW, mmol, mass and volume are calculated; type over any to override.', 10000);
    }
    /** Is the active cell shown as chemistry (by its look, or because its text has a formula)? */
    chemShown() {
        const s = this.view.sheet;
        if (!s)
            return false;
        const { r, c } = this.view.sel.active;
        const v = s.values.get(keyOf(r, c));
        return showsChem(s.styleAt(r, c)?.chem, v, s.wb.autoChem, typeof v === 'string' ? runsOf(s.cell(r, c)) : undefined);
    }
    /** Put back the calculated values where they were typed over. */
    resetCalculated() {
        const v = this.view;
        const s = v.sheet;
        const R = v.sel.range;
        const keys = s.keysIn(R).filter((k) => s.isOverride(rowOf(k), colOf(k)));
        if (!keys.length) {
            this.host.flash('None of the selected cells has a value typed over a calculated one.');
            return;
        }
        this.edit('Reset to Calculated', (sh) => {
            for (const k of keys)
                sh.setCell(rowOf(k), colOf(k), { style: sh.cell(rowOf(k), colOf(k))?.style });
        });
        this.host.flash(`Reset ${keys.length} cell${keys.length > 1 ? 's' : ''} to the calculated value.`);
    }
    // ---------------------------------------------------------------- clipboard
    /** Copy (or cut) the selected cells. A single structure goes as a drawing, for ChemDraw and Word. */
    async copy(cut = false) {
        const v = this.view;
        const s = v.sheet;
        const wb = this.book;
        if (!s || !wb)
            return;
        v.commitEdit();
        // every block selected: they copy together when they share their rows (side by side) or their columns (one above the other), as in Excel
        const areas = v.areas().map((a) => growToMerges(s, a));
        const side = areas.every((a) => a.r1 === areas[0].r1 && a.r2 === areas[0].r2);
        const stack = areas.every((a) => a.c1 === areas[0].c1 && a.c2 === areas[0].c2);
        if (areas.length > 1 && (!side && !stack || cut)) {
            this.host.flash(cut && (side || stack) ? 'Cut cannot be used on multiple selected ranges at once.' : 'This command cannot be used on multiple ranges that do not align.');
            return;
        }
        const sel = { r1: areas[0].r1, c1: areas[0].c1, r2: areas[0].r2, c2: areas[0].c2 };
        for (let i = 1; i < areas.length; i++) {
            const a = areas[i];
            if (a.r1 < sel.r1)
                sel.r1 = a.r1;
            if (a.c1 < sel.c1)
                sel.c1 = a.c1;
            if (a.r2 > sel.r2)
                sel.r2 = a.r2;
            if (a.c2 > sel.c2)
                sel.c2 = a.c2;
        }
        // (one block is copied as selected, blank cells included, as Excel copies it, with whole columns,
        // rows and huge selections only as far as the cells in use; of several, only a whole column or
        // row stops there, so an empty area is still an area)
        const C = copyRange(s, sel);
        const R = areas.length > 1
            ? { ...sel, r2: sel.r2 >= MAX_ROWS - 1 ? Math.min(sel.r2, Math.max(s.lastRow, s.lastDataRow, sel.r1)) : sel.r2, c2: sel.c2 >= MAX_COLS - 1 ? Math.min(sel.c2, Math.max(s.lastCol, sel.c1)) : sel.c2 }
            : C.r1 <= C.r2 && C.c1 <= C.c2 ? C : { r1: sel.r1, c1: sel.c1, r2: sel.r1, c2: sel.c1 };
        if (!cut && areas.length === 1 && R.r1 === R.r2 && R.c1 === R.c2 && s.cell(R.r1, R.c1)?.structure) {
            const st = s.cell(R.r1, R.c1).structure;
            try {
                this.host.flash(await this.host.copyStructure(st.contents, wb.drawingStyle));
            }
            catch (e) {
                this.host.flash('Could not copy: ' + String(e));
            }
            this.clip = null;
            v.copied = { sheet: s, range: R };
            v.refresh();
            return;
        }
        if ((R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1) > MAX_BLOCK_CELLS) {
            this.host.flash('That is too many cells to copy at once.');
            return;
        }
        // the rows and columns copied: those in a block selected and shown (hidden rows and columns, such as the rows a filter hides,
        // are left out of the text and the HTML table, and of the cells pasted back here)
        const picked = (intervals, lo, hi, hidden) => {
            intervals.sort((a, b) => a[0] - b[0]);
            const out = [];
            let cur = lo;
            for (const [a, b] of intervals) {
                if (b < cur)
                    continue;
                const start = Math.max(cur, a);
                const end = Math.min(hi, b);
                for (let i = start; i <= end; i++)
                    if (!hidden.has(i))
                        out.push(i);
                cur = end + 1;
                if (cur > hi)
                    break;
            }
            return out;
        };
        const rowList = picked(areas.map((a) => [a.r1, a.r2]), R.r1, R.r2, s.hiddenRows);
        const colList = picked(areas.map((a) => [a.c1, a.c2]), R.c1, R.c2, s.hiddenCols);
        if (!rowList.length || !colList.length) {
            this.host.flash('Every row or column selected is hidden, so there is nothing to copy.');
            return;
        }
        for (const r of rowList)
            for (const c of colList) {
                const failure = s.chemistryFailureAt(keyOf(r, c));
                if (!failure)
                    continue;
                this.host.flash(`${failure.detail} The selected cells could not be copied.`, 10000);
                return;
            }
        const whole = rowList.length === R.r2 - R.r1 + 1 && colList.length === R.c2 - R.c1 + 1;
        // (a cut moves every cell of its range, so its cells are all kept)
        const block = whole || cut ? s.copy(R) : pickBlock(s.copy(R), R, rowList, colList);
        const rows = rowList.map((r) => colList.map((c) => this.cellText(s, r, c)));
        const text = toDelimited(rows, '\t').replace(/\r\n$/, '') + '\r\n';
        const own = ownClipText(block, s.wb);
        const id = `${Date.now().toString(36)}${(++copyCount).toString(36)}`;
        this.clip = { text, own, id, block, sheet: s, range: R, cut };
        v.copied = { sheet: s, range: R };
        v.refresh();
        try {
            // (the table carries the copy's mark: what is on the clipboard later is this copy when the mark is the same)
            await this.host.writeCells(own, text, this.htmlTable(s, R, false, whole ? undefined : { rows: rowList, cols: colList }).replace('<table ', `<table ${COPY_MARK}="${id}" `));
            const n = rowList.length * colList.length;
            this.host.flash(`${cut ? 'Cut' : 'Copied'} ${n === 1 ? cellName(rowList[0], colList[0]) : `${rowList.length} × ${colList.length} cells`}${cut ? ': paste to move them' : ''}. Excel gets the values, and SMILES for structures.`);
        }
        catch (e) {
            this.host.flash('Could not use the clipboard: ' + String(e));
        }
    }
    /** A cell as text for other programs: what it shows (structures as SMILES). */
    cellText(s, r, c) {
        const v = s.values.get(keyOf(r, c));
        if (s.cell(r, c)?.structure)
            return typeof v === 'string' ? v : '';
        if (v === undefined || v === null)
            return '';
        if (isError(v))
            return v.code;
        return s.shownText(r, c);
    }
    /** The cells as an HTML table, so Word and Excel keep bold, colours and alignment. */
    htmlTable(s, R, pictures = false, only) {
        const lines = ['<table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse">'];
        const rowsIn = only && new Set(only.rows), colsIn = only && new Set(only.cols);
        for (let r = R.r1; r <= R.r2; r++) {
            if (s.hiddenRows.has(r) || (rowsIn && !rowsIn.has(r)))
                continue;
            const tds = [];
            for (let c = R.c1; c <= R.c2; c++) {
                if (s.hiddenCols.has(c) || (colsIn && !colsIn.has(c)))
                    continue;
                const m = s.mergeAt(r, c);
                if (m && (m.r1 !== r || m.c1 !== c))
                    continue;
                const span = m ? `${m.c2 > m.c1 ? ` colspan="${m.c2 - m.c1 + 1}"` : ''}${m.r2 > m.r1 ? ` rowspan="${m.r2 - m.r1 + 1}"` : ''}` : '';
                const cell = this.cellHtml(s, r, c, pictures);
                tds.push(`<td${span}${cell.attrs}>${cell.body}</td>`);
            }
            lines.push(`<tr>${tds.join('')}</tr>`);
        }
        lines.push('</table>');
        return lines.join('');
    }
    /** One cell for an HTML table: its look as the <td>'s attributes, and what it shows (a structure as a picture, for printing). */
    cellHtml(s, r, c, pictures, fit) {
        const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const picture = () => {
            const st = pictures ? s.cell(r, c)?.structure : undefined;
            if (!st)
                return null;
            const b = this.pictures.box(st), bmp = this.pictures.bitmap(st, 4, true);
            if (!bmp)
                return null;
            // printed pages: shrunk to fit the cell, as the grid shows it (points to pixels: 4/3)
            const k = fit ? Math.min(1, (fit.w - 4) / (b.w * 4 / 3), (fit.h - 4) / (b.h * 4 / 3)) : 1;
            return `<img src="${bmp.toDataURL('image/png')}" style="width:${b.w * k}pt;height:${b.h * k}pt" alt="">`;
        };
        // what the cell shows (its table's look and its conditional formatting too), not only what it was given
        const st = s.shownStyleAt(r, c);
        const look = s.condLook(r, c);
        const v = s.values.get(keyOf(r, c));
        const num = typeof v === 'number';
        // Excel reads a number with x:num and keeps its full value
        const text = fit && look?.hideValue ? '' : this.cellText(s, r, c);
        // typed text: formatting on part of it, and formulas with their numbers lowered and charges
        // raised, as the grid shows them (for copying and printing alike)
        const typed = typeof v === 'string' && !s.cell(r, c)?.structure;
        const runs = typed ? runsOf(s.cell(r, c)) : undefined;
        const rich = typed ? cellTextHtml(text, st, runs && runs.map((x) => x.text).join('') === text ? runs : undefined, showsChem(st?.chem, v, s.wb.autoChem, runs)) : null;
        const css = [];
        if (st?.bold)
            css.push('font-weight:700');
        if (st?.italic)
            css.push('font-style:italic');
        // (a line on the cell would run under every piece of rich text: its pieces carry their own)
        // (Strikethrough from the ribbon is the cell's strike, a file's own is excel.strike)
        const lines = rich === null ? [...(st?.underline ? ['underline'] : []), ...(st?.strike || st?.excel?.strike ? ['line-through'] : [])] : [];
        if (lines.length)
            css.push(`text-decoration:${lines.join(' ')}`);
        // a whole cell lowered or raised (Subscript, Superscript), where there is no rich text to carry it
        const lowered = st?.pos ?? (st?.excel?.vertAlign === 'superscript' ? 'sup' : st?.excel?.vertAlign === 'subscript' ? 'sub' : undefined);
        if (rich === null && lowered)
            css.push(`vertical-align:${lowered === 'sup' ? 'super' : 'sub'}`);
        // a double or accounting underline: as CSS draws one, and as Excel's own HTML names it
        const uKind = st?.underline ? st.excel?.u : undefined;
        if (rich === null && uKind)
            css.push(`text-decoration-style:${/^double/.test(uKind) ? 'double' : 'solid'};text-underline-style:${uKind === 'singleAccounting' ? 'single-accounting' : uKind === 'doubleAccounting' ? 'double-accounting' : 'double'}`);
        // (a file's colors, alignment and fonts are checked or quoted, so none can end the style or add a rule)
        const color = safeColor(st?.color), fill = safeColor(st?.fill);
        if (color)
            css.push(`color:${color}`);
        if (fill)
            css.push(`background:${fill}`);
        // a data bar, an icon or a sparkline, as a picture behind the text (printing: the grid draws them itself)
        const marks = fit ? cellMarks(s, r, c, fit.w, fit.h) : '';
        if (marks)
            css.push(`background-image:url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${n2(fit.w)}" height="${n2(fit.h)}">${marks}</svg>`)}")`, 'background-repeat:no-repeat', 'background-position:0 0');
        if (st?.align && /^(left|center|right|justify)$/.test(st.align))
            css.push(`text-align:${st.align}`);
        for (const side of ['top', 'right', 'bottom', 'left']) {
            const b = st?.borders?.[side];
            if (b)
                css.push(`border-${side}:${b.style === 'thick' ? '2.25pt' : b.style === 'medium' ? '1.5pt' : '.5pt'} ${b.style === 'double' ? 'double' : b.style === 'dashed' ? 'dashed' : b.style === 'dotted' ? 'dotted' : 'solid'} ${safeColor(b.color) ?? '#000'}`);
        }
        // numbers sit on the right unless set otherwise, as on screen
        if (num && !st?.align)
            css.push('text-align:right');
        if (fit) {
            if (st?.valign === 'top' || st?.valign === 'middle')
                css.push(`vertical-align:${st.valign}`);
            if (st?.wrap)
                css.push('white-space:pre-wrap');
            else
                css.push('white-space:pre;overflow:hidden');
            if (st?.size)
                css.push(`font-size:${Number(st.size)}pt`);
            if (st?.font)
                css.push(`font-family:${cssFamily(st.font)}, Calibri, Carlito, Arial, sans-serif`);
        }
        else {
            // copied: the font and size the grid shows (cells with none of their own are in the theme's body font)
            css.push(`font-size:${Number(st?.size ?? CELL_SIZE)}pt`);
            const family = st?.font ?? (s.wb.theme ? themeOf(s.wb.theme).minor : undefined);
            if (family)
                css.push(`font-family:${cssFamily(family)}`);
        }
        return { attrs: `${num ? ` x:num="${v}"` : ''}${css.length ? ` style="${esc(css.join(';')).replace(/"/g, '&quot;')}"` : ''}`, body: picture() ?? rich ?? esc(text).replace(/\n/g, '<br>') };
    }
    /** File > Print and Print Preview: the sheet's pages, as its page setup lays them out. */
    /** (`sheet`, by its place in the workbook: that one in place of the one showing, for the whole workbook) */
    printedSheet(opts) {
        if (opts.sheet !== undefined) {
            this.view.commitEdit();
            return this.view.asSheet(opts.sheet, () => this.printedSheet({ ...opts, sheet: undefined }));
        }
        const v = this.view, s = v.sheet, wb = this.book;
        if (!s || !wb)
            return null;
        v.commitEdit();
        const sel = opts.selection ? s.clip(growToMerges(s, v.sel.range)) : null;
        if (opts.selection && !sel)
            return null;
        return printSheet(wb, s, this.printDeps(), { selection: sel ?? undefined, ignoreArea: opts.ignoreArea, file: opts.file, ...(opts.numbers ? { numbers: opts.numbers } : {}), ...(opts.cut ? { cut: opts.cut } : {}) });
    }
    /** How many pages a sheet of the workbook prints on (Print Entire Workbook's page numbers). */
    printedCount(i) {
        const s = this.book?.sheets[i];
        return s ? this.view.asSheet(i, () => pagesPrinted(s, this.printDeps(), { file: '' })) : 0;
    }
    /** The cells printed as the grid shows them. */
    printDeps() {
        const v = this.view;
        return {
            rowHeight: (r) => v.rowHeight(r),
            cellHtml: (sh, r, c) => {
                const m = sh.mergeAt(r, c);
                const w = m ? Array.from({ length: m.c2 - m.c1 + 1 }, (_, i) => v.colWidth(m.c1 + i)).reduce((a, b) => a + b, 0) : v.colWidth(c);
                const h = m ? Array.from({ length: m.r2 - m.r1 + 1 }, (_, i) => v.rowHeight(m.r1 + i)).reduce((a, b) => a + b, 0) : v.rowHeight(r);
                return this.cellHtml(sh, r, c, true, { w, h });
            },
        };
    }
    /**
     * The objects on the pages File ▸ Print will print (`selection`, `ignoreArea` as printedSheet has
     * them), with their cropped pictures cut down to the part shown (sheet-print.ts cropSheetPictures),
     * and the sheet they are of: printedSheet prints them only with that sheet.
     */
    async printedObjects(opts, pixels, progress) {
        const v = this.view, s = opts.sheet === undefined ? v.sheet : this.book?.sheets[opts.sheet];
        if (!s)
            return { sheet: null, objects: [], missed: 0 };
        v.commitEdit();
        const sel = opts.selection ? s.clip(growToMerges(s, v.sel.range)) : null;
        const what = { selection: sel ?? undefined, ignoreArea: opts.ignoreArea, file: '' };
        // (which objects are on the pages, and which pieces are, both worked out with that sheet the one measured)
        const pick = () => ({ on: opts.selection && !sel ? [] : objectsPrinted(s, this.printDeps(), what), printed: onPrintedPage(s, this.printDeps(), what) });
        const { on, printed } = opts.sheet === undefined ? pick() : v.asSheet(opts.sheet, pick);
        return cropSheetPictures(on, pixels, s, progress, printed);
    }
    /** Split view's Insert: a drawing into the selected cell, as pasting one would. */
    putStructure(contents) {
        const v = this.view;
        const s = v.sheet;
        if (!s || !this.book)
            return;
        v.commitEdit();
        if (isBlankDrawing(contents)) {
            this.host.flash('There is nothing to insert into the cell.');
            return;
        }
        const m = s.mergeAt(v.sel.active.r, v.sel.active.c);
        const r = m?.r1 ?? v.sel.active.r, c = m?.c1 ?? v.sel.active.c;
        if (s.colDefs.has(c) && r >= s.colDefs.get(c).firstRow) {
            this.host.flash('This column calculates a property: put structures in the column of structures.');
            return;
        }
        this.edit('Insert Structure', (sh) => sh.setStructure(r, c, contents));
        this.host.flash(`Put the structure in ${cellName(r, c)}. Double-click it to change it.`);
        this.view.focus();
    }
    /**
     * Cells on the clipboard: those copied here (with where they came from), our own copy from another window, or null.
     * `wb`: the workbook the paste was started in (another can be showing once the clipboard is read).
     */
    async readBlock(e, wb) {
        let got;
        try {
            // (a cut pending: the clipboard's mark says whether it is still that copy, in browsers that can't keep our own cells)
            got = await this.host.readCells(e, !!this.clip?.cut);
        }
        catch (err) {
            this.host.flash('Could not read the clipboard: ' + String(err));
            return null;
        }
        let block = null;
        let fromClip = false;
        // the copy made here: the clipboard's own cells are the very ones put there (when it has them), or, where it can't hold them,
        // its text is the same; text another program put there is never taken for a cut or copy made here
        // (the mark of a copy made here can survive in a table changed in another program and copied back: its text must be the same too)
        const sameText = got.text !== undefined && normalizeEol(got.text) === normalizeEol(this.clip?.text ?? '');
        const ours = this.clip && !got.foreign && (got.own !== undefined ? got.own === this.clip.own : got.copyId !== undefined ? got.copyId === this.clip.id && sameText : sameText);
        if (this.clip && ours) {
            block = this.clip.block;
            fromClip = true;
        }
        else if (got.own) {
            try {
                const o = JSON.parse(got.own);
                if (o?.kind === OWN_KIND)
                    block = reviveBlock(o.block, o.book, wb);
            }
            catch {
                block = null;
            }
        }
        if (!block && !got.drawing && got.text !== undefined && got.text !== '') {
            const rows = parsePasted(got.text);
            const width = maxOf(rows.map((x) => x.length));
            block = { rows: rows.length, cols: width, cells: rows.map((x) => x.map((t) => (t === '' ? undefined : { input: t }))), origin: null, foreign: true };
        }
        return { got, block, fromClip };
    }
    /** Paste Special: some part of the copied cells, combined, skipping blanks or turned (see data-tools). */
    async pasteWith(o) {
        const v = this.view;
        const s = v.sheet;
        const wb = this.book;
        if (!s || !wb)
            return;
        v.commitEdit();
        const R = { ...v.sel.range };
        const read = await this.readBlock(null, wb);
        if (!read)
            return;
        const { got, block, fromClip } = read;
        if (!block) {
            this.host.flash(got.drawing ? 'Paste Special pastes cells: the clipboard holds a drawing.' : 'Copy some cells first: Paste Special pastes cells.');
            return;
        }
        if (block.rows * block.cols > MAX_BLOCK_CELLS) {
            this.host.flash('That is too many cells to paste at once.');
            return;
        }
        if (fromClip && this.clip.cut) {
            this.host.flash('Paste Special works on copied cells: copy them (Ctrl+C) rather than cut them.', 6000);
            return;
        }
        const at = { row: R.r1, col: R.c1 };
        // (as in Excel, cells that would run off the sheet aren't pasted at all, rather than only the part that fits)
        const rowsIn = o.transpose ? block.cols : block.rows, colsIn = o.transpose ? block.rows : block.cols;
        if (o.what !== 'widths' && (at.row + rowsIn > MAX_ROWS || at.col + colsIn > MAX_COLS)) {
            this.host.flash('The copied cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000);
            return;
        }
        const src = fromClip ? { sheet: this.clip.sheet, range: this.clip.range } : null;
        let target = { r1: at.row, c1: at.col, r2: at.row, c2: at.col };
        if (!this.editSheet(s, o.transpose ? 'Paste Transposed' : 'Paste Special', (sh) => { target = pasteSpecial(sh, at, block, o, src); }, R, false, () => target))
            return;
        if (this.book === wb && v.sheet === s)
            v.select(target, { r: target.r1, c: target.c1 });
    }
    /** Paste at the selection: cells copied here, a drawing (into the active cell), or text from Excel and elsewhere. */
    async paste(e, what = 'all') {
        const v = this.view;
        const s = v.sheet;
        const wb = this.book;
        if (!s || !wb)
            return;
        v.commitEdit();
        const ink = what === 'all' ? this.pageInk?.paste(e) ?? false : false;
        if (ink === true || (ink && await ink)) {
            if (!this.canInk())
                this.host.flash('Ink is drawn on a sheet, not on a dashboard.');
            return;
        }
        if (v.sheet !== s)
            return;
        // (the cell and range asked for: reading the clipboard can take a while, and another sheet be showing by then)
        const at = { ...v.sel.active };
        const R = { ...v.sel.range };
        const read = await this.readBlock(e, wb);
        if (!read)
            return;
        const { got, fromClip, block } = read;
        if (!block && got.drawing) {
            // (Paste Values or Paste Formatting: a drawing is neither, and never takes a cell's formula or value away)
            if (what !== 'all') {
                this.host.flash(what === 'formats' ? 'There is no formatting to paste: the clipboard holds a drawing.' : 'There are no values to paste: the clipboard holds a drawing.');
                return;
            }
            if (isBlankDrawing(got.drawing)) {
                this.host.flash('There is nothing to paste.');
                return;
            }
            const m = s.mergeAt(at.r, at.c);
            const rr = m?.r1 ?? at.r, cc = m?.c1 ?? at.c;
            if (s.colDefs.has(cc) && rr >= s.colDefs.get(cc).firstRow) {
                this.host.flash('This column calculates a property: paste structures into the column of structures.');
                return;
            }
            if (!this.editSheet(s, 'Paste Structure', (sh) => sh.setStructure(rr, cc, got.drawing), { r1: rr, c1: cc, r2: rr, c2: cc }))
                return;
            this.host.flash(`Pasted the structure into ${cellName(rr, cc)}. Double-click it to change it.${got.drawingNote ? ` ${got.drawingNote}` : ''}`, got.drawingNote ? 8000 : undefined);
            return;
        }
        if (!block) {
            this.host.flash(got.picture ? 'Pictures can\'t go in a cell yet: paste structures, or text from Excel.' : 'There is nothing to paste.');
            return;
        }
        // a block pasted on a larger selection that holds it a whole number of times is repeated (as in Excel)
        const selRows = R.r2 - R.r1 + 1, selCols = R.c2 - R.c1 + 1;
        const timesR = selRows % block.rows === 0 && selRows < MAX_ROWS ? selRows / block.rows : 1;
        const timesC = selCols % block.cols === 0 && selCols < MAX_COLS ? selCols / block.cols : 1;
        // (as many cells as a copy takes at most, a block alone or repeated: more would keep the sheet busy for minutes)
        if (timesR * timesC * block.rows * block.cols > MAX_BLOCK_CELLS) {
            this.host.flash('That is too many cells to paste at once. Copy fewer cells, or select fewer to fill.');
            return;
        }
        const top = R.r1, left = R.c1;
        const target = { r1: top, c1: left, r2: top + block.rows * timesR - 1, c2: left + block.cols * timesC - 1 };
        // cells cut here move, onto this sheet or another of the workbook (onto one of another workbook they are copied there, and emptied where they were)
        const cutClip = fromClip && this.clip.cut ? this.clip : null;
        // cut cells only move whole, as in Excel: pasting just their values or formatting would empty
        // the old place of what isn't pasted (review: Cut then Paste Formatting deleted the values)
        if (cutClip && what !== 'all') {
            this.host.flash(`${what === 'values' ? 'Paste Values' : 'Paste Formatting'} works on copied cells: copy them (Ctrl+C) rather than cut them.`, 6000);
            return;
        }
        const cut = cutClip && cutClip.sheet.wb === wb && wb.sheets.includes(cutClip.sheet) ? cutClip : null;
        const b = block;
        // cut cells that would run off the sheet aren't moved (as in Excel), so none are lost (#372);
        // from another workbook too, where they would be emptied there after the paste
        if (cutClip && !moveFits(cutClip.range, { row: top, col: left })) {
            this.host.flash('The cut cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000);
            return;
        }
        // copied cells that would run off the sheet aren't pasted at all either (as in Excel), rather than only the part that fits
        if (target.r2 >= MAX_ROWS || target.c2 >= MAX_COLS) {
            this.host.flash('The copied cells don\'t fit there: they would run past the edge of the sheet. Select a cell further up or to the left.', 6000);
            return;
        }
        if (!this.editSheet(s, cut ? 'Move' : 'Paste', (sh) => {
            if (cut) {
                // moving: the old place is emptied first (where it doesn't overlap the new one)
                cut.sheet.moveTo(cut.range, sh, { row: top, col: left });
                return;
            }
            for (let i = 0; i < timesR; i++)
                for (let j = 0; j < timesC; j++)
                    sh.paste({ row: top + i * b.rows, col: left + j * b.cols }, b, what);
        }, R, false, () => target))
            return;
        // (two workbooks keep their own lists of changes, so this is one step in each: Undo in a workbook takes back its part)
        if (cutClip && !cut && this.editSheet(cutClip.sheet, 'Cut', (sh) => sh.clear(cutClip.range, 'all'))) {
            this.host.flash('Pasted here, and cleared from the other workbook. Undo in each workbook takes back its part.', 6000);
        }
        if (cutClip) {
            this.clip = null;
            v.copied = null;
        }
        if (this.book === wb && v.sheet === s)
            v.select(target, { r: top, c: left }, { r: top, c: left });
        // text from elsewhere (not cells copied here): SMILES in it is drawn
        if (!fromClip && !got.own && what !== 'formats')
            void this.pastedSmiles(s, target);
    }
    /**
     * Copy as SMILES: the structures in the selection, one per line. `leftOut` is told, when some were
     * copied and others refused (an atom with too many bonds), how many were left out and why, for the
     * message saying what was copied.
     */
    async copySmiles(leftOut) {
        const v = this.view;
        const s = v.sheet;
        if (!s)
            return null;
        const R = s.clip(v.sel.range);
        if (!R)
            return null;
        const out = [];
        let busy = false;
        let failure;
        // (the first structure that couldn't be read for another reason, a structure the engine refuses)
        let other;
        let refused = 0;
        /** Whether a structure was left out for being hidden whole (then there is nothing to copy, not nothing selected). */
        let allHidden = false;
        /** Each reason a structure was refused, once. */
        const why = new Set();
        for (const k of s.keysIn(R).sort((a, b) => a - b)) {
            if (s.hiddenRows.has(rowOf(k)) || s.hiddenCols.has(colOf(k)))
                continue;
            const whole = s.cells.get(k)?.structure;
            if (!whole)
                continue;
            // (only what is shown, as Copy As Molfile and Copy As CDXML: hidden text boxes, shapes and ChemDraw objects stay out)
            const st = shownStructure(whole, this.book?.drawingStyle ?? ACS_1996);
            if (st !== whole && !st.contents.atoms.length) {
                allHidden = true;
                continue;
            }
            const p = this.chem.structure(st);
            if (isError(p)) {
                if (p.code === '#BUSY!')
                    busy = true;
                else if (p instanceof ChemistryEngineError)
                    failure ??= p;
                else {
                    other ??= p;
                    refused++;
                    why.add((p.detail || p.code).replace(/\.$/, ''));
                }
                continue;
            }
            out.push(p.smiles);
        }
        if (busy) {
            await this.chem.settled();
            return this.copySmiles(leftOut);
        }
        // (a failed engine could not read the structures: say so, rather than copy some of them)
        if (failure) {
            this.host.flash(`${failure.detail} No SMILES were copied.`, 10000);
            return null;
        }
        if (!out.length) {
            // (said here, so the reason a structure was refused is not followed by a second, generic message)
            this.host.flash(other ? `No SMILES were copied: ${other.detail || other.code}` : allHidden ? NOTHING_TO_COPY : 'Select cells with structures in them to copy their SMILES.', other ? 10000 : undefined);
            return null;
        }
        if (other)
            leftOut?.(`${refused} structure${refused === 1 ? ' was' : 's were'} left out (${[...why].join('; ')}).`);
        return out.join('\n');
    }
    // ---------------------------------------------------------------- undo
    /** The name of the step Undo (or Redo) would take back: null with none, '' when it has no name. */
    history(redo = false) {
        const wb = this.book;
        if (!wb || !(redo ? wb.canRedo() : wb.canUndo()))
            return null;
        return redo ? wb.redoLabel : wb.undoLabel;
    }
    undo() {
        const wb = this.book;
        if (!wb)
            return;
        this.view.cancelEdit();
        const p = wb.undo();
        if (!p) {
            this.host.flash('Nothing to undo.');
            return;
        }
        this.showPlace(p);
    }
    redo() {
        const wb = this.book;
        if (!wb)
            return;
        this.view.cancelEdit();
        const p = wb.redo();
        if (!p) {
            this.host.flash('Nothing to redo.');
            return;
        }
        this.showPlace(p);
    }
    showPlace(p) {
        const wb = this.book;
        const i = wb.sheets.indexOf(p.sheet);
        if (i >= 0 && i !== wb.active)
            this.view.goSheet(i);
        this.view.refresh();
        if (i >= 0)
            this.view.select(p.sel, { r: p.sel.r1, c: p.sel.c1 });
        // (the Fields window shows the PivotTable as Undo or Redo left it)
        this.pivots.workbookChanged();
    }
    selectAll() {
        this.view.selectAll();
    }
    // ---------------------------------------------------------------- right-click menu
    contextMenu(x, y, where) {
        const v = this.view;
        const s = v.sheet;
        const R = v.sel.range;
        const overrides = s.keysIn(R).some((k) => s.isOverride(rowOf(k), colOf(k)));
        const structure = !!s.cell(v.sel.active.r, v.sel.active.c)?.structure;
        // the same menu as the Canvas's: Title Case names, each command's key, groups that open beside their row
        const act = (label, run, cmd, more = {}) => ({ label, run, cmd, ...more });
        // a row that opens a menu of its own (a gallery) beside it
        const opens = (label, open) => ({ label, run: (r) => open(r.right - 2, r.top - 5), opens: true });
        const items = [
            // Cut, Copy, Paste and Delete in a row, as every mode's menu starts (UI audit U13)
            { row: [{ cmd: 'cut', label: 'Cut' }, { cmd: 'copy', label: 'Copy' }, { cmd: 'paste', label: 'Paste' }, { cmd: 'clear-contents', label: 'Delete' }] },
            null,
            act('Paste Values', () => void this.paste(null, 'values')),
            act('Paste Special…', () => this.run('paste-special'), 'paste-special'),
            null,
        ];
        if (where === 'row') {
            items.push(act('Insert Rows Above', () => this.insertCells('row'), 'insert-cells'), act('Delete Rows', () => this.deleteCells('row'), 'delete-cells'), act('Hide Rows', () => this.hide('row', true), 'hide-rows'), act('Show Hidden Rows', () => this.hide('row', false), 'unhide-rows'), act('Row Height…', () => void this.askSize('row')), act('Fit Height to Contents', () => v.autoFitLines('row', R.r1, this.reachOf(R, 'row'))));
        }
        else if (where === 'col') {
            items.push(act('Insert Columns to the Left', () => this.insertCells('col'), 'insert-cells'), act('Delete Columns', () => this.deleteCells('col'), 'delete-cells'), act('Hide Columns', () => this.hide('col', true), 'hide-cols'), act('Show Hidden Columns', () => this.hide('col', false), 'unhide-cols'), act('Column Width…', () => void this.askSize('col')), act('Fit Width to Contents', () => v.autoFitLines('col', R.c1, this.reachOf(R, 'col'))));
            if (s.colDefs.has(R.c1))
                items.push(act('Change the Column\'s Formula…', () => void this.editColumnFormula(R.c1)), act('Convert Column to Values', () => void this.freezeColumn(R.c1)));
        }
        else {
            // in a PivotTable, its own commands first, as Excel's menu has them
            const pivot = this.pivots.contextItems(x, y);
            if (pivot)
                items.push(...fromTuples(pivot), null);
            const q = this.queries.here();
            if (q)
                items.push(act('Refresh', () => void this.queries.refresh(q).then((p) => this.host.flash(p ?? `Refreshed ${q.name}.`, p ? 8000 : 2500))), act('Edit Query…', () => this.queries.editor(q, null, false)), null);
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
            if (!note)
                items.push(act('New Comment', () => void this.notes.newComment(), 'new-comment'), act('New Note', () => void this.notes.newNote(), 'new-note'));
            else if (note.kind === 'comment')
                items.push(act('Show Comment', () => this.notes.edit()), act('Delete Comment', () => this.notes.remove()));
            else
                items.push(act('Edit Note', () => this.notes.edit()), act('Delete Note', () => this.notes.remove()), act(note.shown ? 'Hide Note' : 'Show Note', () => this.notes.toggleShown()));
            items.push(act('Pick From Drop-down List…', () => v.openDropDown()));
            // links, as Excel's right-click menu has them
            const link = v.linkOf(v.sel.active.r, v.sel.active.c);
            items.push(null);
            if (link)
                items.push(...linkMenuLines(link, () => void this.run('insert-link'), () => this.run('remove-link')).map((l, i) => ({ label: l.label, run: l.run, ...(i === 0 ? { cmd: 'insert-link' } : {}), ...(l.title ? { title: l.title } : {}) })));
            else
                items.push(act('Link…', () => void this.run('insert-link'), 'insert-link'));
        }
        items.push(null, act('Sort Smallest to Largest', () => void this.sort(false)), act('Sort Largest to Smallest', () => void this.sort(true)), act('Custom Sort…', () => this.run('custom-sort')), act(s.filter ? 'Filter Off' : 'Filter', () => this.toggleFilter(), 'filter'), null, 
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
            ] }, null, opens('Conditional Formatting', (px, py) => this.formatting.conditionalMenu(px, py)), act('Data Validation…', () => this.validation.dialog()));
        const table = this.tableHere();
        if (table) {
            items.push(opens('Table Style', (px, py) => this.formatting.tableMenu(px, py, (style) => this.formatting.setTable(table, { style }, 'Table Style'))), act(table.totals ? 'Remove the Totals Row' : 'Add a Totals Row', () => this.formatting.toggleTotals(table)), act('Convert Table to Range', () => this.formatting.convertToRange(table)));
        }
        else
            items.push(opens('Format as Table', (px, py) => this.formatting.tableMenu(px, py)));
        // Escape puts the keys back on the cell
        const back = document.activeElement;
        showContextMenu(x, y, items, { run: (cmd) => this.run(cmd), escaped: () => { if (back instanceof HTMLElement && back.isConnected)
                back.focus({ preventScroll: true }); } });
    }
    async askSize(kind) {
        const v = this.view;
        const R = v.sel.range;
        const cur = kind === 'row' ? v.rowHeight(R.r1) : v.colWidth(R.c1);
        const ans = await ask(kind === 'row' ? 'Row Height' : 'Column Width', [{ name: 'px', label: kind === 'row' ? 'Height' : 'Width', value: String(Math.round(cur)), type: 'number', unit: 'pixels' }]);
        // (a cleared box is no size, not a size of nothing)
        const n = ans && ans.px.trim() !== '' ? Number(ans.px) : NaN;
        if (!ans || !Number.isFinite(n) || n < 0)
            return;
        this.edit(kind === 'row' ? 'Row Height' : 'Column Width', (sh) => {
            const end = this.reachOf(R, kind);
            if (kind === 'row')
                for (let r = R.r1; r <= end; r++)
                    sh.setRowHeight(r, Math.min(2000, n));
            else
                for (let c = R.c1; c <= end; c++)
                    sh.setColWidth(c, Math.min(2000, n));
        });
        v.focus();
    }
    /** Change the formula a property column works out (the override for a whole column). */
    async editColumnFormula(col) {
        const s = this.view.sheet;
        const d = s.colDefs.get(col);
        if (!d)
            return;
        const ans = await ask(`Formula for column ${colName(col)}`, [{ name: 'f', label: `Row ${d.firstRow + 1}`, value: d.formula }], {
            note: 'Each row below gets the same formula, moved down a row at a time. Cells typed over keep their own values.',
        });
        const f = ans?.f.trim();
        if (!f || this.view.sheet !== s || !this.book)
            return;
        const formula = f.startsWith('=') ? f : `=${f}`;
        const problem = this.book.formulaProblem(formula);
        if (problem) {
            this.host.flash(`That formula can't be read: ${problem}`, 8000);
            return;
        }
        this.edit('Column Formula', (sh) => sh.setColDef(col, { ...d, formula }));
    }
    /** A property column becomes plain values (as they show now; results still being worked out are waited for). */
    async freezeColumn(col) {
        const s = this.view.sheet;
        if (!s.colDefs.has(col))
            return;
        const busy = () => {
            for (let r = s.colDefs.get(col).firstRow; r <= s.lastDataRow; r++) {
                if (s.isOverride(r, col))
                    continue;
                const val = s.values.get(keyOf(r, col));
                if (isError(val) && val.code === '#BUSY!')
                    return true;
            }
            return false;
        };
        if (busy() || this.chem.busy) {
            this.book.recalc();
            do {
                await this.chem.settled();
                // (the sheet or the column may have changed meanwhile)
                if (this.view.sheet !== s || !this.book || !s.colDefs.has(col))
                    return;
                this.book.recalc();
            } while (this.chem.busy);
        }
        const d = s.colDefs.get(col);
        for (let r = d.firstRow; r <= s.lastDataRow; r++) {
            if (s.isOverride(r, col))
                continue;
            const failure = s.chemistryFailureAt(keyOf(r, col));
            if (!failure)
                continue;
            this.host.flash(`${failure.detail} The formulas were kept, because their values could not be calculated.`, 10000);
            return;
        }
        let errors = 0, unfinished = 0;
        this.edit('Convert Column to Values', (sh) => {
            for (let r = d.firstRow; r <= s.lastDataRow; r++) {
                if (sh.isOverride(r, col))
                    continue;
                const val = sh.values.get(keyOf(r, col));
                const cell = sh.cell(r, col);
                // an error (#N/A…) is kept as its text: a cell can't hold one as a plain value; a result not worked out yet is left empty
                const pending = isError(val) && val.code === '#BUSY!';
                if (pending)
                    unfinished++;
                else if (isError(val))
                    errors++;
                // (text stays text: 00123, TRUE or 5% worked out as text would be read back as a number or a yes/no value)
                const input = val === undefined || val === null || pending ? undefined : isError(val) ? val.code
                    : typeof val === 'string' ? textInput(val) : plainText(val);
                sh.setCell(r, col, { ...cell, input });
            }
            sh.setColDef(col, undefined);
        });
        if (errors)
            this.host.flash(`${errors === 1 ? 'One cell contained an error' : `${errors} cells contained errors`}, kept as text.`, 6000);
        if (unfinished)
            this.host.flash(`${unfinished === 1 ? 'One result was' : `${unfinished} results were`} not calculated yet, so ${unfinished === 1 ? 'its cell is' : 'those cells are'} empty.`, 6000);
    }
    // ---------------------------------------------------------------- the side panel and ribbon state
    selectionChanged() {
        this.pageInk?.update();
        this.showActive();
        this.analysis.selectionChanged();
        this.pivots.selectionChanged();
        this.schedulePanel();
    }
    schedulePanel() {
        if (this.panelQueued)
            return;
        this.panelQueued = true;
        requestAnimationFrame(() => {
            this.panelQueued = false;
            this.renderPanel();
            this.showRibbonState();
            this.chartGallery.refresh(true);
        });
    }
    /** On a dashboard sheet the ribbon shows the Dashboard tab (and Chart while a chart tile is picked)
     *  instead of the cell tabs, and the formula bar hides. True when the sheet is a dashboard. */
    dashRibbon(s) {
        const tab = (n) => this.ribbon.querySelector(`[data-sh-tab=${n}]`);
        const selected = this.ribbon.querySelector('[data-sh-tab][aria-selected=true]')?.dataset.shTab;
        const on = !!s.dashboard;
        document.querySelector('#formula-bar').hidden = on || !formulaBarPrefs.shown;
        tab('home').hidden = on;
        tab('formulas').hidden = on;
        tab('draw').hidden = on;
        tab('data').hidden = on;
        tab('dashboard').hidden = !on;
        if (!on) {
            if (selected === 'dashboard')
                this.showRibbonTab('home');
            this.dashShown = null;
            return false;
        }
        tab('table').hidden = true;
        tab('pivot').hidden = true;
        const t = this.view.dash.pickedTile;
        const chart = t?.kind === 'chart';
        tab('chart').hidden = !chart;
        if (this.dashShown !== s || selected === 'home' || selected === 'formulas' || selected === 'draw' || selected === 'data' || selected === 'pivot' || selected === 'table' || (selected === 'chart' && !chart))
            this.showRibbonTab('dashboard');
        if (chart && this.chartShown !== t.id)
            this.showRibbonTab('chart');
        this.chartShown = chart ? t.id : null;
        this.dashShown = s;
        return true;
    }
    /** The ribbon shows the active cell's look (Bold pressed, its number format…). */
    showRibbonState() {
        const s = this.view.sheet;
        if (!s)
            return;
        if (this.dashRibbon(s))
            return;
        const { r, c } = this.view.sel.active;
        const st = s.styleAt(r, c) ?? {};
        // (some buttons are on two tabs, as in Excel: Filter on Home and on Data)
        this.showStatusBar();
        // commands that cannot run here are greyed, with the reason in the tooltip (S15, S85)
        paintCanRun(this.ribbon.querySelectorAll('button[data-sh]'), 'sh', (n) => this.cannotRun(n, true));
        const press = (name, on) => {
            for (const b of document.querySelectorAll(`#sheet-ribbon [data-sh="${cssEscape(name)}"], #sheet-statusbar [data-sh="${cssEscape(name)}"]`)) {
                if (b instanceof HTMLInputElement)
                    b.checked = on;
                else
                    b.setAttribute('aria-pressed', String(on));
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
        for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="split-window"]'))
            m.setAttribute('aria-checked', String(!!s.split));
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
        const fontBox = this.ribbon.querySelector('#sh-font');
        if (fontBox && document.activeElement !== fontBox) {
            const minor = themeOf(this.book?.theme).minor;
            fontBox.value = st.font ?? minor;
            fontBox.placeholder = minor;
        }
        // the Sparkline tab shows while the active cell has a sparkline
        const spark = this.sparks.here();
        const stab = this.ribbon.querySelector('[data-sh-tab=sparkline]');
        if (stab) {
            if (!spark && stab.getAttribute('aria-selected') === 'true')
                this.showRibbonTab('insert');
            stab.hidden = !spark;
            if (spark && spark.group.id !== this.sparkShown)
                this.showRibbonTab('sparkline');
            this.sparkShown = spark?.group.id ?? null;
            if (spark) {
                const g = spark.group;
                for (const k of ['line', 'column', 'winloss'])
                    press(`spark-type-${k}`, g.kind === k);
                for (const box of this.ribbon.querySelectorAll('[data-spark-opt]')) {
                    const opt = box.dataset.sparkOpt;
                    box.checked = !!g[opt];
                    box.disabled = opt === 'markers' && g.kind !== 'line';
                }
            }
        }
        const note = s.noteAt(r, c);
        press('show-note', !!note?.shown);
        for (const [name, on] of [['edit-note', note?.kind === 'note'], ['show-note', note?.kind === 'note'], ['delete-note', !!note]]) {
            const b = this.ribbon.querySelector(`[data-sh="${cssEscape(name)}"]`);
            if (b)
                b.disabled = !on;
        }
        // (Edit ▸ Data Tools ▸ Remove Embedded Objects is greyed, saying why, by the can-run table as its menu opens)
        for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="show-all-notes"]'))
            m.setAttribute('aria-checked', String(this.notes.showAll));
        for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="circle-invalid"]'))
            m.setAttribute('aria-checked', String(this.view.circleInvalid));
        for (const m of document.querySelectorAll('[role="menuitemcheckbox"][data-cmd="show-page-breaks"]'))
            m.setAttribute('aria-checked', String(this.view.showPageBreaks));
        // File > Print: ticks by the page setup in use
        const ps = s.pageSetup;
        const margins = this.page.marginPreset(), scaling = this.page.scalingNow(), paper = ps?.paper ?? defaultPaper(navigator.language);
        const ticks = {
            'print-gridlines': !!ps?.gridlines, 'print-headings': !!ps?.headings,
            'sheet-portrait': ps?.orientation !== 'landscape', 'sheet-landscape': ps?.orientation === 'landscape',
            'sheet-margins-normal': margins === 'normal', 'sheet-margins-wide': margins === 'wide', 'sheet-margins-narrow': margins === 'narrow',
            'sheet-no-scaling': scaling === 'none', 'sheet-fit-page': scaling === 'page', 'sheet-fit-columns': scaling === 'columns', 'sheet-fit-rows': scaling === 'rows',
        };
        for (const k of Object.keys(SHEET_PAPERS))
            ticks[`sheet-paper-${k}`] = k === paper;
        tickMenuItems(document, ticks);
        const fmt = this.ribbon.querySelector('#sh-numfmt');
        const code = st.numFmt ?? 'General';
        let opt = [...fmt.options].find((o) => o.value === code);
        if (!opt) {
            opt = [...fmt.options].find((o) => o.value === 'custom');
            opt.text = describeFormat(code);
        }
        else
            fmt.querySelector('option[value=custom]').text = 'Other…';
        fmt.value = opt.value;
        const size = this.ribbon.querySelector('#sh-size');
        if (document.activeElement !== size)
            size.value = String(st.size ?? 11);
        const sw = (sel, colour, fallback) => {
            const el = this.ribbon.querySelector(sel);
            if (el)
                el.style.background = safeColor(colour) ?? fallback;
        };
        sw('[data-sh=text-colour] .sw', st.color, '#000000');
        sw('[data-sh=fill-colour] .sw', st.fill, 'transparent');
        // the Chart tab shows while a chart is picked, and comes to the front when one is first picked
        const chart = this.view.selectedChart;
        const ctab = this.ribbon.querySelector('[data-sh-tab=chart]');
        if (!chart && ctab.getAttribute('aria-selected') === 'true')
            this.showRibbonTab('insert');
        ctab.hidden = !chart;
        if (chart && chart.id !== this.chartShown)
            this.showRibbonTab('chart');
        this.chartShown = chart?.id ?? null;
        // PivotTable Analyze shows while the active cell is in a PivotTable
        const pt = chart ? undefined : this.pivots.here();
        const ptab = this.ribbon.querySelector('[data-sh-tab=pivot]');
        if (ptab) {
            if (!pt && ptab.getAttribute('aria-selected') === 'true')
                this.showRibbonTab('home');
            ptab.hidden = !pt;
            if (pt && pt.id !== this.pivotShown)
                this.showRibbonTab('pivot');
            this.pivotShown = pt?.id ?? null;
        }
        // Table Design shows while the active cell is in a table
        const t = chart ? undefined : s.tableAt(r, c);
        const tab = this.ribbon.querySelector('[data-sh-tab=table]');
        if (!t && tab.getAttribute('aria-selected') === 'true')
            this.showRibbonTab('home');
        tab.hidden = !t;
        if (t) {
            for (const box of this.ribbon.querySelectorAll('[data-table-opt]'))
                box.checked = !!t[box.dataset.tableOpt];
            const name = this.ribbon.querySelector('#sh-table-name');
            if (document.activeElement !== name)
                name.value = t.name;
            this.ribbon.querySelector('#sh-table-header').value = t.custom?.header ?? '#4472c4';
            this.ribbon.querySelector('#sh-table-band').value = t.custom?.band ?? '#d9e1f2';
        }
    }
    /** The panel on the right: what the active cell holds, how its value is worked out, and its format. */
    renderPanel() {
        const s = this.view.sheet;
        const wb = this.book;
        const p = this.panel;
        if (!s || !wb) {
            p.replaceChildren();
            return;
        }
        if (s.dashboard) {
            const t = this.view.dash.pickedTile;
            if (t?.kind !== 'chart')
                this.dashUi.bindChart(null);
            // keep the panel while one of its boxes is being typed in
            const key = JSON.stringify([t?.id ?? null, s.dashboard]);
            if (p.contains(document.activeElement) && p.dataset.dash === key)
                return;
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
            // keep the panel while one of its boxes is being typed in
            if (p.contains(document.activeElement) && p.dataset.chart === String(chart.id) && p.dataset.chartKey === JSON.stringify(chart))
                return;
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
            if (p.dataset.object === key)
                return;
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
        const parts = [];
        const para = (text, cls = '') => Object.assign(document.createElement('p'), { textContent: text, className: cls });
        const button = (label, fn, title = '') => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            if (title)
                b.title = title;
            b.addEventListener('click', fn);
            return b;
        };
        const rowOfButtons = (...bs) => { const d = document.createElement('div'); d.className = 'cp-buttons'; d.append(...bs); return d; };
        if (cell?.compound)
            parts.push(...this.compounds.card(cell.compound, r, c));
        const loadedBy = this.queries.here();
        if (loadedBy) {
            parts.push(para(`Loaded by the query ${loadedBy.name}.`, 'cp-note'), rowOfButtons(button('Refresh', () => void this.queries.refresh(loadedBy).then((p) => this.host.flash(p ?? `Refreshed ${loadedBy.name}.`, p ? 8000 : 2500)), 'Read its source again and run its steps'), button('Edit Query…', () => this.queries.editor(loadedBy, null, false), 'Open the Query Editor on it')));
        }
        if (cell?.structure) {
            parts.push(para('A drawn structure.'), rowOfButtons(button('Change…', () => this.drawStructure(r, c), 'Open the drawing tools on it (or double-click the cell)'), button('Insert Property Columns…', () => void this.propertyColumns(), 'Columns of formula, MW, HRMS m/z… calculated for every structure in this column')));
            parts.push(this.structureTable(cell.structure, c));
        }
        else if (def) {
            const own = s.isOverride(r, c);
            const shifted = s.effectiveInput(r, c);
            if (own) {
                parts.push(para(`Typed over the calculated value. The column calculates ${defFormula(s, r, c)}.`, 'cp-note'), rowOfButtons(button('Reset to Calculated', () => this.resetCalculated())));
            }
            else {
                const calculated = para(`Calculated by the column: ${shifted}`);
                addInfo(calculated, 'Type in the cell to put a custom value instead.');
                parts.push(calculated);
            }
            parts.push(rowOfButtons(button('Change the Column\'s Formula…', () => void this.editColumnFormula(c))));
        }
        else if (cell?.input?.startsWith('=')) {
            parts.push(para('A formula:'), Object.assign(document.createElement('code'), { textContent: cell.input, className: 'cp-formula' }));
        }
        else if (cell?.input) {
            parts.push(para(typeof v === 'number' ? 'A number.' : typeof v === 'boolean' ? 'TRUE or FALSE.' : 'Text.'));
        }
        else {
            parts.push(para('Empty. Type, paste, or draw a structure here (Chemistry ▸ Structure).', 'muted'));
        }
        if (isError(v)) {
            const f = s.formulas.get(k);
            const problem = f ? wb.formulaProblem(f) : null;
            const e = v;
            parts.push(para(`${e.code === '#BUSY!' ? 'Calculating…' : `${e.code}: ${problem ?? e.detail}`}`, e.code === '#BUSY!' ? 'muted' : 'cp-error'));
        }
        else if (v !== undefined && v !== null && (cell?.input?.startsWith('=') || def)) {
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
        fmt.value = st?.numFmt ?? 'General';
        fmt.spellcheck = false;
        fmt.title = 'An Excel number format: 0.00, 0.0%, 0.00E+00, #,##0, or a number with a unit such as 0.0" mg/mL" (General for none)';
        fmt.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
                e.preventDefault();
                const code = fmt.value.trim();
                this.style('Number Format', { numFmt: !code || /^general$/i.test(code) ? undefined : code });
                this.view.focus();
            }
            else if (e.key === 'Escape') {
                e.preventDefault();
                this.view.focus();
            }
        });
        fmtRow.append(Object.assign(document.createElement('span'), { textContent: 'Format' }), fmt);
        parts.push(fmtRow, para(describeFormat(st?.numFmt), 'muted small'));
        p.replaceChildren(...parts);
    }
    /** A structure's properties, each with a button to add it as a column. */
    structureTable(st, col) {
        const box = document.createElement('div');
        const got = this.chem.structure(st);
        if (isError(got)) {
            box.append(Object.assign(document.createElement('p'), { textContent: got.code === '#BUSY!' ? 'Calculating its properties…' : got.detail, className: 'muted' }));
            return box;
        }
        const m = got;
        const table = document.createElement('table');
        table.className = 'cp-props';
        const add = (name, value, adduct, why) => {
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
            if (why)
                th.append(infoIcon(why));
            tr.append(th, td, act);
            table.append(tr);
        };
        const num = (x, d) => x.toFixed(d);
        if (hasWildcard(m)) {
            // (the reason is in an "i", not a line of its own: UI rule 2)
            const tr = document.createElement('tr');
            const th = document.createElement('th');
            th.append('Formula and mass', infoIcon('This structure has a wildcard atom (*), so its formula, molecular weight, exact mass and HRMS m/z are not calculated.'));
            tr.append(th, Object.assign(document.createElement('td'), { textContent: '—' }), document.createElement('td'));
            table.append(tr);
        }
        else {
            add('FORMULA', m.formula);
            add('MW', num(m.mw, 2));
            add('EXACTMASS', num(m.exact, 4));
            for (const a of ['[M+H]+', '[M+Na]+']) {
                const mz = propertyValue('HRMS', m, [a]);
                if (typeof mz === 'number')
                    add('HRMS', num(mz, 4), a);
            }
        }
        // (a salt or a mixture has no logP or logS: the row says why, as the column's #N/A does)
        const estimate = (name) => {
            const v = propertyValue(name, m);
            if (typeof v === 'number')
                add(name, num(v, 2));
            else
                add(name, '—', undefined, isError(v) ? v.detail : undefined);
        };
        estimate('CLOGP');
        add('TPSA', num(m.tpsa, 1));
        add('HBD', String(m.hbd));
        add('HBA', String(m.hba));
        add('ROTB', String(m.rotb));
        estimate('LOGS');
        if (m.pka != null)
            add('PKA', num(m.pka, 1));
        if (m.pkaH != null)
            add('PKAH', num(m.pkaH, 1));
        if (m.bp != null)
            add('BP', num(m.bp - 273.15, 0));
        if (m.mp != null)
            add('MP', num(m.mp - 273.15, 0));
        add('SMILES', m.smiles);
        add('INCHIKEY', m.inchikey);
        box.append(table);
        return box;
    }
}
/** The formula a property column gives a row (for the panel). */
function defFormula(s, r, c) {
    const d = s.colDefs.get(c);
    return shiftFormula(d.formula, r - d.firstRow, 0);
}
/** What to keep as a cell's typing for a text value, so it is read back as the same text (a leading ' where it would be a number, a formula or a yes/no value). */
function textInput(t) {
    if (!t)
        return t;
    const v = valueInput(t);
    return v.startsWith("'") || !/^[=+\-@]/.test(t) ? v : `'${t}`;
}
/** A value as plain text (numbers in full). */
function plainText(v) {
    return typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v === null ? '' : String(v);
}
// (the end's line breaks taken off in one pass: an end-anchored pattern retries from each one of a long run)
const normalizeEol = (t) => trimEndNewlines(t.replace(/\r\n/g, '\n'));
/** Each open workbook's id on the clipboard, made when it is first copied from (never saved: it lasts while the program runs). */
const clipBooks = new WeakMap();
let clipBookCount = 0;
function clipBookId(wb) {
    let id = clipBooks.get(wb);
    if (!id)
        clipBooks.set(wb, (id = `${Date.now().toString(36)}-${(++clipBookCount).toString(36)}`));
    return id;
}
/** Our own clipboard copy of some cells, as text: the cells, and the id of the workbook they came from. */
export function ownClipText(block, wb) {
    return JSON.stringify({ kind: OWN_KIND, version: 1, block, book: clipBookId(wb) });
}
/**
 * Cells read back from our own clipboard copy (structures get ids of their own). Copied from the workbook pasted into
 * (`book`, the id ownClipText wrote), they are known as its own again (CellBlock.from), so a picture placed in a cell
 * is pasted with it, as from a copy that never left the program.
 */
export function reviveBlock(b, book, into) {
    const out = {
        ...b,
        cells: b.cells.map((row) => row.map((c) => {
            if (!c)
                return undefined;
            const out = { ...c, structure: c.structure ? makeStructure(c.structure.contents, c.structure.source) : undefined };
            // (a rich value's pointer only as a whole number from 1, and its input only as text)
            const rich = c.rich;
            if (rich !== undefined && !(rich && typeof rich === 'object' && Number.isInteger(rich.vm) && rich.vm >= 1 && (rich.input === undefined || typeof rich.input === 'string')))
                delete out.rich;
            return out;
        })),
    };
    // (JSON keeps an empty place as null: undefined again, as in a block that never left the program)
    const empty = (grid) => grid?.map((row) => row.map((x) => x ?? undefined));
    if (b.shown)
        out.shown = empty(b.shown);
    if (b.notes)
        out.notes = empty(b.notes);
    if (into && typeof book === 'string' && clipBooks.get(into) === book)
        Object.defineProperty(out, 'from', { value: into, enumerable: false });
    return out;
}
/** A PivotTable's [name, action, enabled?] items as right-click menu items (a name ending ▸ opens a menu of its own). */
function fromTuples(items) {
    return items.map((it) => {
        if (!it)
            return null;
        const sub = it[0].endsWith(' ▸');
        return { label: sub ? it[0].slice(0, -2) : it[0], run: () => it[1](), disabled: it[2] === false, ...(sub ? { opens: true } : {}) };
    });
}
/** A cell's reading's notes kept once each in `said`, and its atom lists and query bonds added to `query` (said once, added up, by notesOf). */
function noteInto(said, query, res) {
    for (const n of res.notes)
        if (n !== res.query?.note)
            said.add(n);
    if (res.query)
        addQueryCounts(query, res.query.counts);
}
/** What a column's readings said: each note once, then the atom lists and query bonds of all the cells. */
function notesOf(said, query) {
    const q = queryNoteText(query);
    return q ? [...said, q] : [...said];
}
