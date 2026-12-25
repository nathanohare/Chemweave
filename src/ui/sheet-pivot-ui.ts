// PivotTables and PivotCharts, as Excel makes them: Insert > PivotTable asks for the records and
// where the report goes, then the PivotTable Fields window (fields ticked or dragged to Filters,
// Columns, Rows and Values) builds the report as each change is made. The PivotTable tab and the
// right-click menu on a report refresh it, change how its numbers are summed or shown, show the
// records behind a number, chart it, and take it away.

import { whyAway } from './sheet-away';
import { afterPress } from './after-press';
import type { SheetView } from './sheet-view';
import { popupMenu } from './sheet-view';
import { ToolWindow, absText } from './tool-window';
import { ask } from './ask';
import { addInfo } from './info-tip';
import type { Sheet, Workbook } from '../sheet/workbook';
import { contentOf } from '../sheet/cell-holds';
import { MAX_ROWS, MAX_COLS, rangeName, inRange, sameRange } from '../sheet/refs';
import { readRef, newChartId, type Chart } from '../sheet/chart';
import {
  type PivotTable, type PivotFn, type ShowAs, type PivotLayout, type PivotValueField, type PivotSource, type PivotReport,
  filePivot,
  PIVOT_FN_LABELS, SHOW_AS_LABELS, hiddenItems, newPivotId, newPivotName, valueCaption, valueNames, fieldItems, hiddenList, hidesItem, itemNames, detailRecords, pivotChartSeries,
} from '../sheet/pivot';
import { readSource, reportOf, reportRange, placeProblem, wouldCover, writePivot, removePivot, pivotAt, sourceText, sourceRange, writeDetails, withoutExcelFields, excelFieldsNote } from '../sheet/pivot-sheet';

export interface PivotUiHost {
  readonly view: SheetView;
  flash(msg: string, ms?: number): void;
  /** Whether a workbook is still open, showing or not. */
  isOpen?(book: Workbook): boolean;
}

type Area = 'filters' | 'cols' | 'rows' | 'values';
const AREA_NAMES: Record<Area, string> = { filters: 'Filters', cols: 'Columns', rows: 'Rows', values: 'Values' };
const LAYOUT_NAMES: Record<PivotLayout, string> = { compact: 'Compact Form', outline: 'Outline Form', tabular: 'Tabular Form' };

export class SheetPivots {
  /** The PivotTable the Fields window is open on: its sheet and id. */
  private fieldsOf: { sheet: Sheet; id: number } | null = null;
  private fieldsWin: ToolWindow | null = null;
  /** Field List: the Fields window shows whenever the active cell is in a PivotTable (Close turns it off). */
  private fieldListOn = true;
  /** The PivotTable as the Fields window last drew it (a different one after Undo or Redo). */
  private shown: PivotTable | null = null;

  constructor(private host: PivotUiHost) {}

  private get view(): SheetView {
    return this.host.view;
  }

  private get wb(): Workbook {
    return this.host.view.wb!;
  }

  /** The PivotTable under the active cell. */
  here(): PivotTable | undefined {
    const s = this.view.sheet;
    return s ? pivotAt(s, this.view.sel.active.r, this.view.sel.active.c) : undefined;
  }

  /**
   * The active cell moved (or another sheet or workbook came up): as in Excel, the Fields window
   * shows while the active cell is in a PivotTable (following it onto another one) and hides
   * outside one, coming back on a PivotTable while Field List is on.
   */
  selectionChanged(): void {
    const pt = this.here();
    const open = !!this.fieldsWin && ToolWindow.open === this.fieldsWin;
    if (!pt) { if (open) this.hideFields(); return; }
    // (never over another tool window, such as one picking cells)
    if (!open && ToolWindow.open) return;
    if (this.fieldListOn && (!open || pt.id !== this.fieldsOf?.id || this.fieldsOf?.sheet !== this.view.sheet)) this.fieldsWindow();
    else this.workbookChanged();
  }

  /** The workbook changed under the Fields window (Undo, Redo): it shows the PivotTable as it is now. */
  workbookChanged(): void {
    if (!this.fieldsWin || ToolWindow.open !== this.fieldsWin) return;
    if ((this.current()?.pt ?? null) !== this.shown) this.renderFields();
  }

  /** Field List on the PivotTable tab: shows the Fields window, or hides it (and keeps it hidden). */
  toggleFields(): void {
    if (this.fieldsWin && ToolWindow.open === this.fieldsWin) { this.fieldListOn = false; this.hideFields(); return; }
    this.fieldsWindow();
  }

  /** The Fields window taken away (Field List stays as it was). */
  hideFields(): void {
    const w = this.fieldsWin;
    if (!w) return;
    const on = this.fieldListOn;
    w.close();
    this.fieldListOn = on;
  }

  // ---------------------------------------------------------------- changing a PivotTable

  /** The PivotTable as kept now (undo may have changed it). */
  private current(f = this.fieldsOf): { sheet: Sheet; pt: PivotTable } | null {
    if (!f) return null;
    const pt = f.sheet.pivots.find((p) => p.id === f.id);
    // (no workbook is showing once the last one is closed under a window)
    return pt && this.host.view.wb?.sheets.includes(f.sheet) ? { sheet: f.sheet, pt } : null;
  }

  /**
   * Write a PivotTable again with a change made to it, as one undoable step. Asks before the
   * report grows over cells in use, and refuses when it would run into another PivotTable.
   */
  private async apply(s: Sheet, changed: PivotTable, label: string, quiet = false): Promise<boolean> {
    // (typing still open goes in first: the report and the question are made with it)
    this.view.commitEdit();
    const pt = withoutExcelFields(this.wb, s, changed);
    const rep = reportOf(this.wb, s, pt);
    if (typeof rep === 'string') { this.host.flash(rep, 6000); return false; }
    const R = reportRange(pt, rep);
    const problem = placeProblem(s, pt, R);
    if (problem) { this.host.flash(problem, 6000); return false; }
    const wb = this.wb, was = s.pivots.find((p) => p.id === pt.id);
    // (what the cells it takes hold: agreed to for these, not for what is typed into them while the question is open)
    const held = (): string => {
      const out: string[] = [];
      for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) { const x = contentOf(s.cell(r, c)); if (x) out.push(`${r},${c} ${x}`); }
      return out.join(' ');
    };
    if (wouldCover(s, pt, R) && !quiet) {
      const before = held();
      const ok = await ask('Replace the cells?', [], { ok: 'Replace', note: `The PivotTable report would overwrite existing cell data (${rangeName(R)}). Replace it?` });
      if (!ok) return false;
      if (this.view.wb === wb) this.view.commitEdit();
      if (this.view.wb !== wb || !wb.sheets.includes(s) || s.pivots.find((p) => p.id === pt.id) !== was) { this.host.flash(`${label} was not done: ${whyAway(this.host, wb) ?? (wb.sheets.includes(s) ? 'the PivotTable was changed meanwhile' : 'its sheet was deleted')}.`, 6000); return false; }
      // (looked at again after the question: the sheet may change while it is open, and data added may make the report larger)
      const again = reportOf(wb, s, pt);
      if (typeof again === 'string' || rangeName(reportRange(pt, again)) !== rangeName(R)) { this.host.flash(typeof again === 'string' ? again : `${label} was not done: the data changed meanwhile, and the report now takes other cells. Try again.`, 6000); return false; }
      const now = placeProblem(s, pt, R);
      if (now) { this.host.flash(now, 6000); return false; }
      if (held() !== before) { this.host.flash(`${label} was not done: the cells it would replace were changed meanwhile. Try again.`, 6000); return false; }
    }
    // (on the PivotTable's own sheet, whichever is showing now)
    wb.edit(label, () => writePivot(s, pt), this.view.sheet === s ? this.view.place() : { sheet: s, sel: R });
    this.view.refresh();
    if (this.fieldsWin && ToolWindow.open === this.fieldsWin && this.fieldsOf?.id === pt.id) this.renderFields();
    const lost = excelFieldsNote(pt);
    if (lost) this.host.flash(lost, 8000);
    return true;
  }

  private change(label: string, fn: (pt: PivotTable) => PivotTable, of = this.fieldsOf): void {
    // (a window opened for a PivotTable asks about that one; the Fields window may be on another sheet's by now)
    const away = of?.id === this.fieldsOf?.id && of?.sheet === this.fieldsOf?.sheet ? this.fieldsWin?.guard?.() : undefined;
    // (the window is made again from the PivotTable the next time its workbook shows)
    if (away) { this.fieldsWin!.error(away); this.shown = null; return; }
    const c = this.current(of);
    // (a change that is refused or answered Cancel leaves the PivotTable as it was, so the window shows it so)
    if (c) void this.apply(c.sheet, fn(c.pt), label).then((ok) => { if (!ok && this.fieldsWin && ToolWindow.open === this.fieldsWin) this.renderFields(); });
  }

  /** The same once a press that left a box has had its click, on the PivotTable the box was for: the press may show another's fields. */
  private changeAfterPress(label: string, fn: (pt: PivotTable) => PivotTable): void {
    const of = this.fieldsOf;
    afterPress(() => this.change(label, fn, of));
  }

  // ---------------------------------------------------------------- Insert PivotTable

  /** Insert > PivotTable: the records, and where the report goes. With chart, a PivotChart too. */
  insertWindow(chart = false): void {
    const s = this.view.sheet;
    if (!s || s.dashboard) return;
    const pt = this.here();
    if (pt && chart) { this.insertChart(s, pt); return; }
    const { r, c } = this.view.sel.active;
    const R = this.view.sel.range;
    const table = s.tableAt(r, c);
    // (a selection running past the cells in use, everything selected say, as far as its last filled cell; nothing on a blank sheet)
    const block = R.r1 !== R.r2 || R.c1 !== R.c2 ? s.chartableIn(R) : s.currentRegion(r, c);
    const w = new ToolWindow(chart ? 'Create PivotChart' : 'Create PivotTable');
    w.home = s;
    w.bind(() => this.view.wb, this.wb, s);
    w.note('Choose the data that you want to analyze');
    const src = w.ref('Table/Range:', table ? table.name : !block || (s.value(block.r1, block.c1) === null && block.r1 === block.r2) ? '' : absText(block, null));
    const g = w.group(`Choose where you want the ${chart ? 'PivotChart' : 'PivotTable'} to be placed`);
    const where = w.radios('pivot-where', [['new', 'New Worksheet'], ['here', 'Existing Worksheet']], 'new', g);
    const loc = w.ref('Location:', '', g);
    loc.placeholder = '$A$1';
    loc.disabled = true;
    for (const radio of where.inputs) radio.addEventListener('change', () => {
      loc.disabled = where.get() !== 'here';
      // Cells picked next go to the Location box when it is turned on, and back to the source when it
      // is off; the focus stays on the option, so the arrow keys still move between them.
      w.pickInto(loc.disabled ? src : loc);
    });
    w.actions('Create', async () => {
      const home = this.wb.sheetNamed(w.home ?? '') ?? s;
      const text = src.value.trim();
      if (!text) return 'Enter the source table or cell range.';
      const at = sourceRange(this.wb, text, home);
      if (typeof at === 'string') return /without \$/.test(at) ? at : 'Invalid reference: enter a cell range with a header row, or a table name.';
      const source = /^[\p{L}_\\][\p{L}\p{M}\p{Nd}_.]*$/u.test(text) && !readRef(this.wb, text, home) ? text : sourceText(at.sheet, at.range);
      const used = this.wb.sheets.flatMap((x) => x.pivots.map((p) => p.name));
      const fresh: PivotTable = {
        id: newPivotId(), name: newPivotName(used), source, at: { row: 2, col: 0 },
        rows: [], cols: [], values: [], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
      };
      const recs = readSource(this.wb, fresh, home);
      if (typeof recs === 'string') return recs;
      let sheet: Sheet;
      if (where.get() === 'here') {
        const l = readRef(this.wb, loc.value, home);
        if (!l) return 'Enter the starting cell for the report.';
        sheet = l.sheet;
        fresh.at = { row: l.range.r1, col: l.range.c1 };
        const rep = reportOf(this.wb, sheet, fresh);
        if (typeof rep === 'string') return rep;
        const problem = placeProblem(sheet, fresh, reportRange(fresh, rep));
        if (problem) return problem;
        if (wouldCover(sheet, fresh, reportRange(fresh, rep))) return 'The PivotTable would overwrite existing cell data. Choose an empty location.';
        this.view.commitEdit();
        this.wb.edit('Insert PivotTable', () => { writePivot(sheet, fresh); if (chart) this.addChart(sheet, fresh); }, this.view.place());
      } else {
        this.view.commitEdit();
        // Excel puts the new sheet before the one with the records
        this.wb.edit('Insert PivotTable', () => {
          sheet = this.wb.addSheet(this.wb.newSheetName(), this.wb.sheets.indexOf(home));
          writePivot(sheet, fresh);
          if (chart) this.addChart(sheet, fresh);
        }, this.view.place());
      }
      this.view.goSheet(this.wb.sheets.indexOf(sheet!));
      this.view.select({ r1: fresh.at.row, c1: fresh.at.col, r2: fresh.at.row, c2: fresh.at.col });
      this.view.refresh();
      setTimeout(() => this.fieldsWindow(sheet, fresh.id));
      return null;
    });
    w.show();
  }

  // ---------------------------------------------------------------- PivotCharts

  /** A PivotChart of a report, beside it (inside an edit). */
  private addChart(s: Sheet, pt: PivotTable, laid?: PivotReport): Chart | null {
    const kept = s.pivots.find((p) => p.id === pt.id) ?? pt;
    const rep = laid ?? reportOf(this.wb, s, kept);
    const series = typeof rep === 'string' ? [] : pivotChartSeries(rep, kept.at, s.name, kept);
    const R = kept.last ?? { r1: kept.at.row, c1: kept.at.col, r2: kept.at.row, c2: kept.at.col + 2 };
    const chart: Chart = {
      id: newChartId(), kind: 'column', title: kept.values.length === 1 ? (typeof rep === 'string' ? undefined : rep.valueNames?.[0]) ?? valueCaption(kept.values[0]) : '', series,
      x: { grid: false }, y: { grid: true }, legend: 'right', pivot: kept.id,
      at: { row: R.r1, col: R.c2 + 2, dx: 0, dy: 0 }, w: 460, h: 280,
    };
    s.setCharts([...s.charts, chart]);
    return chart;
  }

  private insertChart(s: Sheet, pt: PivotTable): void {
    // (with no report to chart, why)
    const rep = reportOf(this.wb, s, pt);
    if (typeof rep === 'string') { this.host.flash(rep, 6000); return; }
    this.view.commitEdit();
    this.wb.edit('Insert PivotChart', () => this.addChart(s, pt, rep), this.view.place());
    this.view.refresh();
    this.host.flash('The PivotChart follows the PivotTable: change the fields, or refresh, and it changes too.');
  }

  /** PivotChart on the PivotTable tab. */
  pivotChart(): void {
    const s = this.view.sheet, pt = this.here();
    if (!s) return;
    if (pt) this.insertChart(s, pt);
    else this.insertWindow(true);
  }

  // ---------------------------------------------------------------- refreshing

  /** Refresh the PivotTable under the active cell (from its source as it is now). */
  refresh(): void {
    const s = this.view.sheet, pt = this.here();
    if (!s || !pt) { this.host.flash('Click in a PivotTable to refresh it.'); return; }
    void this.apply(s, pt, 'Refresh PivotTable');
  }

  /** Refresh All: every PivotTable in the workbook, as one step. With `quiet`, what happened is returned rather than shown. */
  refreshAll(quiet = false): { count: number; problems: string[] } {
    const wb = this.view.wb;
    if (!wb) return { count: 0, problems: [] };
    const all = wb.sheets.flatMap((s) => s.pivots.map((pt) => ({ s, pt })));
    if (!all.length) {
      if (!quiet) this.host.flash('No PivotTables or queries to refresh (data tables recalculate automatically).');
      return { count: 0, problems: [] };
    }
    const problems: string[] = [];
    this.view.commitEdit();
    wb.edit('Refresh All', () => {
      for (const { s, pt } of all) {
        const rep = reportOf(wb, s, pt);
        if (typeof rep === 'string') { problems.push(`${pt.name}: ${rep}`); continue; }
        const R = reportRange(pt, rep);
        const p = placeProblem(s, pt, R);
        if (p) { problems.push(`${pt.name}: ${p}`); continue; }
        // cells a grown report would cover are asked about when it is refreshed on its own, never taken silently
        if (wouldCover(s, pt, R)) { problems.push(`${pt.name}: refreshing would overwrite existing cell data (${rangeName(R)}). Refresh it individually to replace them.`); continue; }
        writePivot(s, pt);
        const lost = excelFieldsNote(pt);
        if (lost) problems.push(lost);
      }
    }, this.view.place());
    this.view.refresh();
    if (!quiet) this.host.flash(problems.length ? problems.join(' ') : `Refreshed ${all.length} PivotTable${all.length > 1 ? 's' : ''}.`, problems.length ? 8000 : 2500);
    return { count: all.length, problems };
  }

  // ---------------------------------------------------------------- the Fields window

  /** The PivotTable Fields window, on the PivotTable under the active cell (or one named). */
  fieldsWindow(sheet?: Sheet, id?: number): void {
    const s = sheet ?? this.view.sheet;
    const pt = id !== undefined ? s?.pivots.find((p) => p.id === id) : this.here();
    if (!s || !pt) { this.host.flash('Click in a PivotTable to show its fields.'); return; }
    this.fieldsOf = { sheet: s, id: pt.id };
    this.fieldListOn = true;
    // (making the window closes the one open, which is not the person turning Field List off)
    const old = this.fieldsWin;
    if (old) { old.onClose = null; this.fieldsWin = null; }
    const w = new ToolWindow('PivotTable Fields', 'pivot-fields');
    w.home = s;
    w.bind(() => this.view.wb, s.wb, s);
    this.fieldsWin = w;
    // Field List is off until asked for again only when the person closed the window (Close or
    // Escape), not when another window, or Clear PivotTable, took its place
    let closing = false;
    w.onClose = () => { if (this.fieldsWin === w) { this.fieldsWin = null; if (closing || w.dismissed) this.fieldListOn = false; } };
    w.button('Close', () => { closing = true; w.close(); }, 'primary');
    this.renderFields();
    w.show();
  }

  /** The Fields window made again from its PivotTable, scrolled where it was and with the focus where it was. */
  private renderFields(): void {
    const back = this.fieldsPlace();
    this.drawFields();
    back();
  }

  /** Where the Fields window is scrolled to and what in it has the focus; the function puts them back once it is drawn again. */
  private fieldsPlace(): () => void {
    const w = this.fieldsWin, id = this.shown?.id;
    if (!w || id === undefined) return () => {};
    const list = () => w.body.querySelector('.pivot-field-list');
    const down = [w.d.scrollTop, w.body.scrollTop, list()?.scrollTop ?? 0];
    const nameOf = (e: HTMLElement) => e.closest<HTMLElement>('.pivot-field')?.dataset.field ?? `${e.tagName} ${e.getAttribute('aria-label') ?? ''} ${(e.closest('label')?.querySelector('span') ?? e).textContent}`;
    const controls = () => [...w.body.querySelectorAll<HTMLElement>('input, select, button, [tabindex]')];
    const at = document.activeElement;
    const held = at instanceof HTMLElement && w.body.contains(at) ? nameOf(at) : null;
    const nth = held === null ? 0 : controls().filter((e) => nameOf(e) === held).indexOf(at as HTMLElement);
    return () => {
      if (this.shown?.id !== id) return;
      [w.d.scrollTop, w.body.scrollTop] = down;
      const now = list();
      if (now) now.scrollTop = down[2];
      if (held === null) return;
      const same = controls().filter((e) => nameOf(e) === held);
      (same[nth] ?? same[0])?.focus({ preventScroll: true });
    };
  }

  private drawFields(): void {
    const w = this.fieldsWin, c = this.current();
    if (!w) return;
    w.body.replaceChildren();
    w.error(null);
    this.shown = c?.pt ?? null;
    if (!c) { w.note('This PivotTable no longer exists.'); return; }
    const { sheet, pt } = c;
    const src = readSource(this.wb, pt, sheet);
    w.note(`${pt.name} · records from ${pt.source.replace(/^=/, '')}`);
    if (typeof src === 'string') { w.note(src, 'tool-error'); return; }
    const used = new Set([...pt.rows, ...pt.cols, ...pt.filters, ...pt.values.map((v) => v.field)]);
    // the fields: ticking one puts numbers in Values and anything else in Rows, as Excel does
    w.note('Choose fields to add to report (or drag them to an area below):');
    const list = document.createElement('div');
    list.className = 'pivot-field-list';
    for (const f of src.fields) {
      const row = document.createElement('label');
      row.className = 'ask-check pivot-field';
      row.dataset.field = f;
      row.draggable = true;
      row.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/x-pivot-field', JSON.stringify({ field: f })); });
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = used.has(f);
      box.addEventListener('change', () => {
        if (box.checked) this.change(`Add ${f}`, (p) => (numeric(src, f) ? { ...p, values: [...p.values, { field: f, fn: 'sum' }] } : { ...p, rows: [...p.rows, f] }));
        else this.change(`Remove ${f}`, (p) => withoutField(p, f));
      });
      const name = document.createElement('span');
      name.textContent = f;
      row.append(box, name);
      // right-click: add it to an area, as Excel's field list offers
      row.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const to = (area: Area) => () => this.change(`Add ${f}`, (p) => moveField(p, f, undefined, undefined, area, Number.MAX_SAFE_INTEGER, src));
        popupMenu(e.clientX, e.clientY, [
          ['Add to Report Filter', to('filters')], ['Add to Row Labels', to('rows')], ['Add to Column Labels', to('cols')], ['Add to Values', to('values')],
          ...(used.has(f) ? [null, ['Remove Field', () => this.change(`Remove ${f}`, (p) => withoutField(p, f))] as [string, () => void]] : []),
        ]);
      });
      if (hiddenItems(pt, f).length) row.append(Object.assign(document.createElement('span'), { className: 'muted', textContent: ' (filtered)' }));
      list.append(row);
    }
    w.body.append(list);
    // the four areas
    const areas = document.createElement('div');
    areas.className = 'pivot-areas';
    for (const area of ['filters', 'cols', 'rows', 'values'] as Area[]) areas.append(this.areaBox(area, pt, src));
    w.body.append(areas);
    // layout
    const g = w.group('Layout');
    const layout = w.select('Report layout', (Object.keys(LAYOUT_NAMES) as PivotLayout[]).map((k) => [k, LAYOUT_NAMES[k]]), pt.layout, g);
    layout.addEventListener('change', () => this.change('Report Layout', (p) => ({ ...p, layout: layout.value as PivotLayout })));
    const sub = w.check('Subtotals', pt.subtotals, g);
    sub.addEventListener('change', () => this.change('Subtotals', (p) => ({ ...p, subtotals: sub.checked })));
    const gr = w.check('Grand Totals for Rows', pt.grandCols, g);
    addInfo(gr.nextElementSibling, 'A Grand Total column at the right (totals each row).');
    gr.addEventListener('change', () => this.change('Grand Totals', (p) => ({ ...p, grandCols: gr.checked })));
    const gc = w.check('Grand Totals for Columns', pt.grandRows, g);
    addInfo(gc.nextElementSibling, 'A Grand Total row at the bottom (totals each column).');
    gc.addEventListener('change', () => this.change('Grand Totals', (p) => ({ ...p, grandRows: gc.checked })));
    if (pt.values.length > 1) {
      const vr = w.check('Σ Values on Rows', !!pt.valuesOnRows, g);
      addInfo(vr.nextElementSibling, 'Σ Values go down the rows instead of across the columns.');
      vr.addEventListener('change', () => this.change('Σ Values', (p) => ({ ...p, valuesOnRows: vr.checked || undefined })));
    }
    const empty = w.text('For empty cells show', pt.emptyText ?? '', g);
    // (after a press that left the box has had its click: the change draws this window again)
    empty.addEventListener('change', () => this.changeAfterPress('Empty Cells', (p) => ({ ...p, emptyText: empty.value === '' ? undefined : empty.value })));
    const name = w.text('PivotTable name', pt.name, g);
    name.addEventListener('change', () => {
      const v = name.value.trim();
      if (!v) { name.value = pt.name; return; }
      if (this.wb.sheets.some((x) => x.pivots.some((p) => p.id !== pt.id && p.name.toLowerCase() === v.toLowerCase()))) { this.host.flash('A PivotTable with this name already exists.'); name.value = pt.name; return; }
      const of = this.fieldsOf;
      afterPress(() => {
        const c = this.current(of);
        if (!c || !filePivot(c.pt)) { this.change('PivotTable Name', (p) => ({ ...p, name: v }), of); return; }
        // (one kept as Excel's file has it takes a name without being laid out again)
        this.view.commitEdit();
        this.wb.edit('PivotTable Name', () => c.sheet.setPivots(c.sheet.pivots.map((p) => (p.id === c.pt.id ? { ...p, name: v } : p))), this.view.place());
        this.view.refresh();
      });
    });
  }

  /** One area of the Fields window: its fields in order, each with a menu, taking dropped fields. */
  private areaBox(area: Area, pt: PivotTable, src: PivotSource): HTMLElement {
    const box = document.createElement('fieldset');
    box.className = 'tw-group pivot-area';
    const legend = document.createElement('legend');
    legend.textContent = area === 'cols' ? 'Columns' : AREA_NAMES[area];
    box.append(legend);
    const names = area === 'values' ? valueNames(pt.values, src.fields) : pt[area];
    const drop = (e: DragEvent, at: number) => {
      const raw = e.dataTransfer?.getData('text/x-pivot-field');
      if (!raw) return;
      e.preventDefault();
      e.stopPropagation();
      const d = JSON.parse(raw) as { field: string; from?: Area; index?: number };
      this.change(`Move ${d.field}`, (p) => moveField(p, d.field, d.from, d.index, area, at, src));
    };
    box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('text/x-pivot-field')) e.preventDefault(); });
    box.addEventListener('drop', (e) => drop(e, names.length));
    if (!names.length) {
      const hint = document.createElement('p');
      hint.className = 'muted pivot-empty';
      hint.textContent = 'Drag fields here';
      box.append(hint);
    }
    names.forEach((label, i) => {
      const field = area === 'values' ? pt.values[i].field : label;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pivot-chip';
      chip.draggable = true;
      chip.textContent = `${label}${area !== 'values' && hiddenItems(pt, field).length ? ' ⏷' : ''} ▾`;
      chip.title = area === 'values' ? 'Click: Value Field Settings, move or remove' : 'Click: filter and sort its items, move or remove';
      chip.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/x-pivot-field', JSON.stringify({ field, from: area, index: i })); });
      chip.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('text/x-pivot-field')) e.preventDefault(); });
      chip.addEventListener('drop', (e) => drop(e, i));
      chip.addEventListener('click', () => {
        const b = chip.getBoundingClientRect();
        this.chipMenu(b.left, b.bottom + 2, area, i, field, src, names.length);
      });
      chip.addEventListener('contextmenu', (e) => { e.preventDefault(); this.chipMenu(e.clientX, e.clientY, area, i, field, src, names.length); });
      box.append(chip);
    });
    return box;
  }

  /** A field's menu in an area: move it, filter or sort its items, its value settings, remove it. */
  private chipMenu(x: number, y: number, area: Area, i: number, field: string, src: PivotSource, count: number): void {
    const move = (to: Area, at?: number) => () => this.change(`Move ${field}`, (p) => moveField(p, field, area, i, to, at ?? Number.MAX_SAFE_INTEGER, src));
    const items: ([string, () => void, boolean?] | null)[] = [
      ['Move Up', move(area, i - 1), i > 0],
      ['Move Down', move(area, i + 2), i < count - 1],
      ['Move to Beginning', move(area, 0), i > 0],
      ['Move to End', move(area), i < count - 1],
      null,
    ];
    for (const to of ['filters', 'rows', 'cols', 'values'] as Area[]) {
      if (to !== area) items.push([`Move to ${to === 'filters' ? 'Report Filter' : to === 'rows' ? 'Row Labels' : to === 'cols' ? 'Column Labels' : 'Values'}`, move(to)]);
    }
    items.push(null);
    if (area === 'values') items.push(['Value Field Settings…', () => void this.valueSettings(i)]);
    else {
      // (a field Excel made, with no column here, has no items to list)
      if (src.fields.includes(field)) items.push(['Filter Items…', () => void this.filterItems(field, src)]);
      items.push(['Sort A to Z', () => this.change(`Sort ${field}`, (p) => ({ ...p, descending: (p.descending ?? []).filter((f) => f !== field) }))]);
      items.push(['Sort Z to A', () => this.change(`Sort ${field}`, (p) => ({ ...p, descending: [...(p.descending ?? []).filter((f) => f !== field), field] }))]);
    }
    items.push(['Remove Field', () => this.change(`Remove ${field}`, (p) => (area === 'values' ? { ...p, values: p.values.filter((_, k) => k !== i) } : { ...p, [area]: p[area].filter((f) => f !== field) }))]);
    popupMenu(x, y, items);
  }

  /** Whether a window's PivotTable is still as it was when the window opened; says so when not. */
  private same(of: SheetPivots['fieldsOf'], pt: PivotTable, label: string): boolean {
    if (this.current(of)?.pt === pt) return true;
    this.host.flash(`${label} was not done: the PivotTable was changed or closed meanwhile.`, 6000);
    return false;
  }

  /** Tick the items of a field that the report counts (Excel's filter drop-down). */
  private async filterItems(field: string, src: PivotSource): Promise<void> {
    const of = this.fieldsOf, c = this.current(of);
    if (!c) return;
    const items = fieldItems(src, field);
    const hid = new Set(hiddenItems(c.pt, field));
    if (items.length > 200) { this.host.flash(`${field} has ${items.length} different items: too many to list. Filter the source instead.`); return; }
    const names = itemNames(items);
    const got = await ask(`Filter: ${field}`, items.map((it, k) => ({ name: `i${k}`, label: names[k], value: String(!hidesItem(hid, it.key)), type: 'checkbox' as const })), { ok: 'Apply Filter', note: 'Clear the items to exclude from the report.' });
    if (!got || !this.same(of, c.pt, `Filter ${field}`)) return;
    const off = new Set(items.filter((_, k) => got[`i${k}`] !== 'true').map((it) => it.key));
    const hidden = hiddenList(items.map((it) => it.key), (k) => off.has(k));
    if (off.size === items.length) { this.host.flash('Keep at least one item checked.'); return; }
    this.change(`Filter ${field}`, (p) => {
      const h: Record<string, string[]> = Object.assign(Object.create(null), p.hidden);
      if (hidden.length) h[field] = hidden;
      else delete h[field];
      return { ...p, hidden: h };
    }, of);
  }

  /** Value Field Settings: how a value field sums its records, how it shows them, its name and number format. */
  async valueSettings(i: number): Promise<void> {
    const of = this.fieldsOf, c = this.current(of);
    const vf = c?.pt.values[i];
    if (!c || !vf) return;
    // the names as the report writes them, made different where two would be the same ("Sum of Yield2")
    const src = readSource(this.wb, c.pt, c.sheet);
    const fields = typeof src === 'string' ? [] : src.fields;
    const shown = valueNames(c.pt.values, fields)[i];
    const got = await ask('Value Field Settings', [
      { name: 'name', label: 'Custom Name', value: shown },
      { name: 'fn', label: 'Summarize value field by', value: vf.fn, options: (Object.keys(PIVOT_FN_LABELS) as PivotFn[]).map((k) => ({ value: k, label: PIVOT_FN_LABELS[k] })) },
      { name: 'show', label: 'Show values as', value: vf.showAs ?? 'normal', options: (Object.keys(SHOW_AS_LABELS) as ShowAs[]).map((k) => ({ value: k, label: SHOW_AS_LABELS[k] })) },
      { name: 'fmt', label: 'Number Format', value: vf.numFmt ?? '', placeholder: 'General', suggestions: ['0', '0.0', '0.00', '#,##0', '0%', '0.0%', '0.00E+00'] },
    ], { note: `Source Name: ${vf.field}` });
    if (!got || !this.same(of, c.pt, 'Value Field Settings')) return;
    const fn = got.fn as PivotFn;
    const next: PivotValueField = { field: vf.field, fn, ...(got.show !== 'normal' ? { showAs: got.show as ShowAs } : {}), ...(got.fmt.trim() ? { numFmt: got.fmt.trim() } : {}) };
    // a caption left as it was follows the new summary ("Sum of" becomes "Average of")
    const name = got.name.trim();
    if (name === shown) { if (vf.name) next.name = vf.name; } else if (name) {
      // (a name typed must be its own, case aside: the report would put a number after it otherwise)
      const others = valueNames(c.sheet.pivots.find((p) => p.id === c.pt.id)?.values ?? c.pt.values, fields).filter((_, k) => k !== i);
      const same = (x: string) => x.toLowerCase() === name.toLowerCase();
      if (others.some(same)) { this.host.flash('That name is already used by another value field.'); return; }
      if (fields.some(same)) { this.host.flash('That name is already used by a field of the source data.'); return; }
      if (name !== valueCaption(vf.name ? { ...vf, name: undefined } : vf) && name !== valueCaption(next)) next.name = name;
    }
    this.change('Value Field Settings', (p) => ({ ...p, values: p.values.map((v, k) => (k === i ? next : v)) }), of);
  }

  // ---------------------------------------------------------------- the PivotTable tab and the right-click menu

  /** Point the Fields window (and changes) at the PivotTable under the active cell. */
  private focusHere(): { sheet: Sheet; pt: PivotTable } | null {
    const s = this.view.sheet, pt = this.here();
    if (!s || !pt) return null;
    this.fieldsOf = { sheet: s, id: pt.id };
    return { sheet: s, pt };
  }

  /** Report Layout, Subtotals and Grand Totals menus (the PivotTable tab). */
  layoutMenu(x: number, y: number): void {
    if (!this.focusHere()) return;
    popupMenu(x, y, (Object.keys(LAYOUT_NAMES) as PivotLayout[]).map((k) => [`Show in ${LAYOUT_NAMES[k]}`, () => this.change('Report Layout', (p) => ({ ...p, layout: k }))]));
  }

  subtotalsMenu(x: number, y: number): void {
    if (!this.focusHere()) return;
    popupMenu(x, y, [
      ['Do Not Show Subtotals', () => this.change('Subtotals', (p) => ({ ...p, subtotals: false }))],
      ['Show All Subtotals', () => this.change('Subtotals', (p) => ({ ...p, subtotals: true }))],
    ]);
  }

  grandMenu(x: number, y: number): void {
    if (!this.focusHere()) return;
    const set = (r: boolean, c: boolean) => () => this.change('Grand Totals', (p) => ({ ...p, grandRows: r, grandCols: c }));
    popupMenu(x, y, [
      ['Off for Rows and Columns', set(false, false)],
      ['On for Rows and Columns', set(true, true)],
      ['On for Rows Only', set(false, true)],
      ['On for Columns Only', set(true, false)],
    ]);
  }

  /** Change Data Source: the records the PivotTable reads. */
  changeSource(): void {
    const c = this.focusHere();
    if (!c) return;
    const w = new ToolWindow('Change PivotTable Data Source');
    w.home = c.sheet;
    w.bind(() => this.view.wb, this.wb, c.sheet);
    const src = w.ref('Table/Range:', c.pt.source.replace(/^=/, ''));
    w.actions('Update Source', () => {
      // (as it is now: its layout may have changed, or it may have been cleared, while this window was open)
      const pt = c.sheet.pivots.find((p) => p.id === c.pt.id);
      if (!pt) return `${c.pt.name} is no longer on ${c.sheet.name}. Close this window.`;
      const text = src.value.trim();
      const at = sourceRange(this.wb, text, c.sheet);
      if (typeof at === 'string') return at;
      const source = readRef(this.wb, text, c.sheet) ? sourceText(at.sheet, at.range) : text;
      const next: PivotTable = { ...pt, source };
      // (other records: laid out from them here, as Excel's parts hold the old ones)
      if (next.file && source !== pt.source) next.file = { ...next.file, print: '' };
      const recs = readSource(this.wb, next, c.sheet);
      if (typeof recs === 'string') return recs;
      // fields that went away leave the report
      for (const f of [...next.rows, ...next.cols, ...next.filters, ...next.values.map((v) => v.field)]) if (!recs.fields.includes(f)) Object.assign(next, withoutField(next, f));
      void this.apply(c.sheet, next, 'Change Data Source');
      return null;
    });
    w.show();
  }

  /** Clear All: the PivotTable and its report go (its PivotCharts become ordinary charts). */
  clear(): void {
    const c = this.focusHere();
    if (!c) return;
    this.view.commitEdit();
    this.wb.edit('Clear PivotTable', () => removePivot(c.sheet, c.pt), this.view.place());
    if (this.fieldsWin && this.fieldsOf?.id === c.pt.id) this.fieldsWin.close();
    this.view.refresh();
  }

  /** Select the whole report. */
  selectReport(): void {
    const pt = this.here();
    if (pt?.last) this.view.select(pt.last);
  }

  /** Says to refresh a report the sheet shows as it no longer would be written. */
  private refreshFirst(): void {
    this.host.flash('This PivotTable no longer matches its source data. Refresh it, then choose Show Details again.', 6000);
  }

  /** Is the active cell a number of the report on the sheet, which has another size now? */
  private resized(s: Sheet, pt: PivotTable): boolean {
    const rep = reportOf(this.wb, s, pt), was = pt.last, { r, c } = this.view.sel.active;
    if (typeof rep === 'string' || !was || !inRange(was, r, c)) return false;
    return !sameRange(was, reportRange(pt, rep)) && r >= pt.at.row + rep.body.row && c >= pt.at.col + rep.body.col;
  }

  /**
   * Has the source changed since the report was written, so that body line `i` and column `j` are now
   * for other items than the sheet shows (-1: no line, or no column, to compare)? (The headings down to that line and across to that column
   * are compared, and with `filters` what its filters say they show, with those of the report as it would be written now.)
   */
  private behind(s: Sheet, pt: PivotTable, rep: PivotReport, i: number, j: number, filters = false): boolean {
    const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
    const same = (r: number, c: number) => text(s.value(pt.at.row + r, pt.at.col + c)) === text(rep.cells[r]?.[c]);
    const { row, col } = rep.body;
    if (filters) for (let r = 0; r < rep.filterRows; r++) for (let c = 0; c < 2; c++) if (!same(r, c)) return true;
    for (let r = row; r <= row + i; r++) for (let c = 0; c < col; c++) if (!same(r, c)) return true;
    for (let c = col; c <= col + j; c++) for (let r = rep.filterRows; r < row; r++) if (!same(r, c)) return true;
    return false;
  }

  /** Where a cell sits in its report: which body line and column, and the report. */
  private bodyCell(): { sheet: Sheet; pt: PivotTable; rep: PivotReport; i: number; j: number } | null {
    const c = this.focusHere();
    if (!c) return null;
    const rep = reportOf(this.wb, c.sheet, c.pt);
    if (typeof rep === 'string') return null;
    const i = this.view.sel.active.r - c.pt.at.row - rep.body.row, j = this.view.sel.active.c - c.pt.at.col - rep.body.col;
    if (i < 0 || j < 0 || i >= rep.body.rows || j >= rep.body.cols) return null;
    return { ...c, rep, i, j };
  }

  /** The value field a number in the body belongs to. */
  private valueIndexHere(): number | null {
    const b = this.bodyCell();
    if (!b || !b.pt.values.length) return null;
    // (which one can't be told by its place while the sheet shows an older report)
    if (b.pt.values.length > 1 && (b.pt.valuesOnRows ? this.behind(b.sheet, b.pt, b.rep, b.i, -1) : this.behind(b.sheet, b.pt, b.rep, -1, b.j))) return null;
    const rep = b.rep;
    return rep.rowLines[b.i]?.value ?? rep.colLines[b.j]?.value ?? 0;
  }

  /** Show Details: the records behind a number, on a new sheet (Excel's double-click on a value). */
  showDetails(): void {
    const b = this.bodyCell();
    if (!b) {
      // (a report that can't be laid out here has no records to show: why)
      const c = this.focusHere(), why = c ? reportOf(this.wb, c.sheet, c.pt) : null;
      if (c && c.pt.values.length && this.resized(c.sheet, c.pt)) { this.refreshFirst(); return; }
      this.host.flash(typeof why === 'string' ? why : 'Click a number in the PivotTable to see the records behind it.', 6000);
      return;
    }
    const src = readSource(this.wb, b.pt, b.sheet);
    const rep = b.rep;
    if (typeof src === 'string') return;
    // (the records add up to the number clicked: more or fewer for the same items change it)
    const { r, c } = this.view.sel.active, was = b.sheet.value(r, c), now = rep.cells[rep.body.row + b.i]?.[rep.body.col + b.j] ?? null;
    const differs = typeof was === 'number' && typeof now === 'number' ? Math.abs(was - now) > 1e-9 * Math.max(Math.abs(was), Math.abs(now)) : typeof was === 'number' || typeof now === 'number';
    if (differs || this.behind(b.sheet, b.pt, rep, b.i, b.j, true)) { this.refreshFirst(); return; }
    const rows = detailRecords(b.pt, src, rep, b.i, b.j);
    if (!rows) return;
    if (rows.length > MAX_ROWS || (rows[0]?.length ?? 0) > MAX_COLS) { this.host.flash('The detail records do not fit on a sheet.', 6000); return; }
    this.view.commitEdit();
    let sheet: Sheet;
    this.wb.edit('Show Details', () => {
      sheet = this.wb.addSheet(this.wb.newSheetName(), this.wb.sheets.indexOf(b.sheet));
      writeDetails(sheet, rows, src.formats);
    }, this.view.place());
    this.view.goSheet(this.wb.sheets.indexOf(sheet!));
    this.view.select({ r1: 0, c1: 0, r2: rows.length - 1, c2: rows[0].length - 1 });
    this.view.refresh();
  }

  /** Items for a cell's right-click menu when it is in a PivotTable (null when it isn't). */
  contextItems(x: number, y: number): ([string, () => void, boolean?] | null)[] | null {
    const c = this.focusHere();
    if (!c) return null;
    const vi = this.valueIndexHere();
    const items: ([string, () => void, boolean?] | null)[] = [
      ['Refresh', () => this.refresh()],
      ['Sort ▸', () => this.sortMenu(x, y)],
    ];
    if (vi !== null) {
      items.push(
        ['Summarize Values By ▸', () => popupMenu(x, y, (Object.keys(PIVOT_FN_LABELS) as PivotFn[]).map((k) => [PIVOT_FN_LABELS[k], () => this.change('Summarize Values By', (p) => ({ ...p, values: p.values.map((v, n) => (n === vi ? { ...v, fn: k, name: typedName(v) } : v)) }))]))],
        ['Show Values As ▸', () => popupMenu(x, y, (Object.keys(SHOW_AS_LABELS) as ShowAs[]).map((k) => [SHOW_AS_LABELS[k], () => this.change('Show Values As', (p) => ({ ...p, values: p.values.map((v, n) => (n === vi ? { ...v, showAs: k === 'normal' ? undefined : k } : v)) }))]))],
        ['Show Details', () => this.showDetails()],
        ['Value Field Settings…', () => void this.valueSettings(vi)],
      );
    } else if (c.pt.values.length && (this.bodyCell() || this.resized(c.sheet, c.pt))) items.push(['Show Details', () => this.showDetails()]);
    items.push(
      ['PivotTable Options ▸', () => popupMenu(x, y, [
        ...(Object.keys(LAYOUT_NAMES) as PivotLayout[]).map((k): [string, () => void] => [`Show in ${LAYOUT_NAMES[k]}`, () => this.change('Report Layout', (p) => ({ ...p, layout: k }))]),
        null,
        [c.pt.subtotals ? 'Do Not Show Subtotals' : 'Show All Subtotals', () => this.change('Subtotals', (p) => ({ ...p, subtotals: !p.subtotals }))],
        [c.pt.grandRows && c.pt.grandCols ? 'Grand Totals Off' : 'Grand Totals On', () => this.change('Grand Totals', (p) => { const on = !(p.grandRows && p.grandCols); return { ...p, grandRows: on, grandCols: on }; })],
      ])],
      ['Show Field List', () => this.fieldsWindow()],
      ['Change Data Source…', () => this.changeSource()],
      ['PivotChart', () => this.pivotChart()],
      ['Select Entire PivotTable', () => this.selectReport()],
      ['Clear PivotTable', () => this.clear()],
    );
    return items;
  }

  /** Sort the field whose labels the active cell is among (else the first row field). */
  private sortMenu(x: number, y: number): void {
    const c = this.current();
    if (!c) return;
    const field = this.labelFieldHere(c.sheet, c.pt) ?? c.pt.rows[0] ?? c.pt.cols[0];
    if (!field) { this.host.flash('Add a row or column field to sort.'); return; }
    popupMenu(x, y, [
      [`Sort ${field} A to Z`, () => this.change(`Sort ${field}`, (p) => ({ ...p, descending: (p.descending ?? []).filter((f) => f !== field) }))],
      [`Sort ${field} Z to A`, () => this.change(`Sort ${field}`, (p) => ({ ...p, descending: [...(p.descending ?? []).filter((f) => f !== field), field] }))],
    ]);
  }

  /** The row or column field of the label under the active cell. */
  private labelFieldHere(s: Sheet, pt: PivotTable): string | undefined {
    const rep = reportOf(this.wb, s, pt);
    if (typeof rep === 'string') return undefined;
    const r = this.view.sel.active.r - pt.at.row, col = this.view.sel.active.c - pt.at.col;
    if (col < rep.body.col && r >= rep.body.row) {
      const line = rep.rowLines[r - rep.body.row];
      // (in compact form the field goes by the line, and an older report on the sheet has others there)
      if (!line || (pt.layout === 'compact' && this.behind(s, pt, rep, r - rep.body.row, -1))) return undefined;
      return pt.layout === 'compact' ? pt.rows[Math.max(0, line.path.length - 1)] : pt.rows[col];
    }
    if (r < rep.body.row && col >= rep.body.col && pt.cols.length) {
      const lvl = r - rep.filterRows - (rep.headRows - Math.max(1, pt.cols.length + (pt.values.length > 1 && !pt.valuesOnRows ? 1 : 0)));
      return pt.cols[Math.max(0, Math.min(pt.cols.length - 1, lvl))];
    }
    return undefined;
  }
}

/** The name a person gave a value field (undefined when it is the automatic one, which follows its summary). */
function typedName(v: PivotValueField): string | undefined {
  return v.name === valueCaption({ ...v, name: undefined }) ? undefined : v.name;
}

/** Does a field hold numbers (so ticking it sums it)? */
function numeric(src: PivotSource, field: string): boolean {
  const i = src.fields.indexOf(field);
  let nums = 0, other = 0;
  for (const r of src.records) {
    const v = r[i];
    if (typeof v === 'number') nums++;
    else if (v !== null && v !== '') other++;
  }
  return nums > 0 && other === 0;
}

/** A PivotTable without a field anywhere (its filter kept for when it comes back). */
function withoutField(p: PivotTable, f: string): PivotTable {
  return { ...p, rows: p.rows.filter((x) => x !== f), cols: p.cols.filter((x) => x !== f), filters: p.filters.filter((x) => x !== f), values: p.values.filter((v) => v.field !== f) };
}

/**
 * Move a field to an area at a place (from another area, or from the field list). A field is in
 * one of Rows, Columns and Filters at a time; Values may hold a field more than once.
 */
export function moveField(p: PivotTable, field: string, from: Area | undefined, index: number | undefined, to: Area, at: number, src: PivotSource): PivotTable {
  const next: PivotTable = { ...p, rows: [...p.rows], cols: [...p.cols], filters: [...p.filters], values: [...p.values] };
  let moving: PivotValueField | null = null;
  if (from === 'values' && index !== undefined) [moving] = next.values.splice(index, 1);
  else if (from === 'values') next.values = next.values.filter((v) => v.field !== field);
  else if (from) next[from] = next[from].filter((x) => x !== field);
  if (from === to && index !== undefined && index < at) at--;
  if (to === 'values') {
    const v: PivotValueField = moving ?? { field, fn: numeric(src, field) ? 'sum' : 'count' };
    next.values.splice(Math.max(0, Math.min(at, next.values.length)), 0, v);
  } else {
    for (const a of ['rows', 'cols', 'filters'] as const) next[a] = next[a].filter((x) => x !== field);
    next[to].splice(Math.max(0, Math.min(at, next[to].length)), 0, field);
  }
  return next;
}

