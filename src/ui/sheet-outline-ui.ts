// Data > Outline in Sheet mode: Group and Ungroup (rows or columns), Auto Outline, Clear Outline,
// Show Detail and Hide Detail, the outline's settings, and the Subtotal window.

import { popupMenu } from './sheet-view';
import type { SheetView } from './sheet-view';
import { ToolWindow } from './tool-window';
import { deleteCount, groupCount, lineAreas, selectedLines } from './sheet-lines';
import type { Sheet } from '../sheet/workbook';
import { Range, MAX_ROWS, MAX_COLS, colName } from '../sheet/refs';
import {
  group, ungroup, clearOutline, autoOutline, outlineGroups, setCollapsed, setSummaryPlaces, addSubtotals, removeSubtotals, SUBTOTAL_FUNCTIONS,
  type Axis, type OutlineGroup,
} from '../sheet/outline';

export interface OutlineHost {
  readonly view: SheetView;
  edit(label: string, fn: (s: Sheet) => void, after?: () => Range): boolean | void;
  /** One undoable change to a given sheet, showing or not; false when it (or its workbook) is gone, or an entry in a cell isn't allowed. */
  editSheet(s: Sheet, label: string, fn: (s: Sheet) => void, sel?: Range): boolean;
  flash(msg: string, ms?: number): void;
  /** The table around the selection: its cells and header row. */
  table(at?: { range: Range; active: { r: number; c: number } }): { data: Range; header: number | null } | null;
}

export class SheetOutline {
  constructor(private host: OutlineHost) {}

  private get view(): SheetView { return this.host.view; }

  /** Whole rows or whole columns picked: that axis; otherwise ask. */
  private axisOf(R: Range): Axis | null {
    if (R.c1 === 0 && R.c2 >= MAX_COLS - 1) return 'row';
    if (R.r1 === 0 && R.r2 >= MAX_ROWS - 1) return 'col';
    return null;
  }

  private span(R: Range, axis: Axis): [number, number] {
    return axis === 'row' ? [R.r1, R.r2] : [R.c1, R.c2];
  }

  groupMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Group…', () => this.group(x, y)],
      ['Auto Outline', () => this.autoOutline()],
    ]);
  }

  ungroupMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['Ungroup…', () => this.ungroup(x, y)],
      ['Clear Outline', () => this.clear()],
    ]);
  }

  /** Group (Shift+Alt+Right): the selected rows or columns a level deeper. */
  group(x?: number, y?: number): void {
    const R = this.view.sel.range;
    const run = (axis: Axis) => {
      const sheet = this.view.sheet;
      if (!sheet) return;
      const used = axis === 'row' ? sheet.lastRow : sheet.lastCol;
      let ok = true;
      // (every block selected with Ctrl; rows two of them are in go one level deeper, not two)
      const areas = lineAreas(this.view.areas(), axis);
      // (the first block of them too long to be grouped whole)
      const cut = areas.find((A) => { const [a, b] = this.span(A, axis); return groupCount(A, axis, used) < (a > used ? b - a + 1 : deleteCount(A, axis, used)); });
      if (this.host.edit(`Group ${axis === 'row' ? 'Rows' : 'Columns'}`, (s) => {
        for (const { at, n: lines } of selectedLines(areas, axis, (A) => groupCount(A, axis, used))) ok = group(s, axis, at, at + lines - 1) && ok;
      }) === false) return;
      if (!ok) this.host.flash('An outline goes seven levels deep at most.');
      else if (cut) this.host.flash(`Only the first ${groupCount(cut, axis, used).toLocaleString('en-US')} ${axis === 'row' ? 'rows' : 'columns'} selected are grouped. Select the rest again to group those too.`, 6000);
    };
    this.pickAxis(R, 'Group', run, x, y);
  }

  /** Ungroup (Shift+Alt+Left). */
  ungroup(x?: number, y?: number): void {
    const R = this.view.sel.range;
    const run = (axis: Axis) => {
      const areas = lineAreas(this.view.areas(), axis);
      let any = false;
      if (this.host.edit(`Ungroup ${axis === 'row' ? 'Rows' : 'Columns'}`, (s) => { for (const { at, n } of selectedLines(areas, axis, (A) => this.span(A, axis)[1] - this.span(A, axis)[0] + 1)) any = ungroup(s, axis, at, at + n - 1) || any; }) === false) return;
      if (!any) this.host.flash(`The selected ${axis === 'row' ? 'rows aren\'t' : 'columns aren\'t'} in a group.`);
    };
    this.pickAxis(R, 'Ungroup', run, x, y);
  }

  private pickAxis(R: Range, what: string, run: (a: Axis) => void, x?: number, y?: number): void {
    const axis = this.axisOf(R);
    if (axis) { run(axis); return; }
    popupMenu(x ?? innerWidth / 3, y ?? innerHeight / 4, [
      [`${what} rows ${R.r1 + 1}–${R.r2 + 1}`, () => run('row')],
      [`${what} columns ${colName(R.c1)}–${colName(R.c2)}`, () => run('col')],
    ]);
  }

  autoOutline(): void {
    const s = this.view.sheet;
    if (!s) return;
    const R = this.view.sel.range;
    // (a selection running past the cells in use as far as its last filled cell; nothing on a blank sheet)
    const block = R.r1 === R.r2 && R.c1 === R.c2 ? s.currentRegion(R.r1, R.c1) : s.chartableIn(R);
    let n = 0;
    if (block && this.host.edit('Auto Outline', (sh) => { n = autoOutline(sh, block); }) === false) return;
    if (!n) this.host.flash('No totals to outline: Auto Outline groups the rows (or columns) a SUM or SUBTOTAL just after them adds up.');
  }

  clear(): void {
    const s = this.view.sheet;
    if (!s || (!s.rowLevels.size && !s.colLevels.size)) { this.host.flash('The sheet has no outline.'); return; }
    this.host.edit('Clear Outline', (sh) => { clearOutline(sh, 'row'); clearOutline(sh, 'col'); });
  }

  /** The innermost group at the active cell (or whose button is there), rows first. */
  private groupHere(open: boolean): { axis: Axis; g: OutlineGroup } | null {
    const s = this.view.sheet;
    if (!s) return null;
    const { r, c } = this.view.sel.active;
    for (const axis of ['row', 'col'] as Axis[]) {
      const at = axis === 'row' ? r : c;
      const gs = outlineGroups(s, axis);
      // the button's row first (where Excel's +/− is), then the deepest group around the cell
      const byButton = gs.filter((g) => g.button === at && g.collapsed === open).sort((a, b) => a.level - b.level)[0];
      if (byButton) return { axis, g: byButton };
      const around = gs.filter((g) => at >= g.from && at <= g.to && g.collapsed === open).sort((a, b) => b.level - a.level)[0];
      if (around) return { axis, g: around };
    }
    return null;
  }

  detail(show: boolean): void {
    const got = this.groupHere(show);
    if (!got) { this.host.flash(show ? 'No collapsed group here: select its summary row (the one with +).' : 'No open group here.'); return; }
    this.host.edit(show ? 'Show Detail' : 'Hide Detail', (s) => setCollapsed(s, got.axis, got.g, !show));
  }

  settings(): void {
    const s = this.view.sheet, wb = this.view.wb;
    if (!s || !wb) return;
    const sel = { ...this.view.sel.range };
    const w = new ToolWindow('Outline Settings');
    w.bind(() => this.view.wb, wb, s);
    w.info('Where the summary rows and columns (the totals) are, beside their details.');
    const below = w.check('Summary rows below detail', !s.outline?.summaryAbove);
    const right = w.check('Summary columns to right of detail', !s.outline?.summaryLeft);
    const symbols = w.check('Show outline symbols', s.viewOpts?.outlineSymbols !== false);
    w.actions('Apply', () => {
      this.view.commitEdit();
      // on the sheet the window was opened on, whichever sheet is showing now
      this.host.editSheet(s, 'Outline Settings', () => {
        const o = { summaryAbove: below.checked ? undefined : true, summaryLeft: right.checked ? undefined : true };
        setSummaryPlaces(s, o.summaryAbove || o.summaryLeft ? o : null);
        const v = { ...s.viewOpts, outlineSymbols: symbols.checked ? undefined : false as const };
        s.setViewOpts(v);
      }, sel);
    });
    w.show();
  }

  /** Data > Subtotal. */
  subtotal(): void {
    const s = this.view.sheet;
    const here = { range: { ...this.view.sel.range }, active: { ...this.view.sel.active } };
    const t = this.host.table();
    if (!s || !t) { this.host.flash('Click in a table of data first (with a header row).'); return; }
    // Subtotal always reads the first row as the headings, as Excel does; when none was found
    // (headings that are numbers, or text that isn't bold) the window says so
    const R: Range = { ...t.data, r1: t.header ?? t.data.r1 };
    if (R.r2 <= R.r1) { this.host.flash('Subtotal needs a header row and rows of data under it.'); return; }
    const cols: [string, string][] = [];
    for (let c = R.c1; c <= R.c2; c++) cols.push([String(c), s.shownText(R.r1, c) || `Column ${colName(c)}`]);
    const w = new ToolWindow('Subtotal');
    w.bind(() => this.view.wb, this.view.wb, s);
    if (t.header === null) w.note(`No header row was found, so row ${R.r1 + 1} is read as the headings (it is not subtotaled). Close this window and put headings over the data if that is not right.`);
    const by = w.select('At each change in', cols, cols[0][0]);
    const fn = w.select('Use function', SUBTOTAL_FUNCTIONS.map(([n, k]) => [String(k), n] as [string, string]), '9');
    const box = w.group('Add subtotal to');
    // the last column that holds numbers is ticked, as in Excel
    let lastNum = -1;
    for (let c = R.c1; c <= R.c2; c++) for (let r = R.r1 + 1; r <= R.r2; r++) if (typeof s.value(r, c) === 'number') { lastNum = c; break; }
    const ticks = cols.map(([c, name]) => [Number(c), w.check(name, Number(c) === lastNum, box)] as const);
    const replace = w.check('Replace current subtotals', true);
    const breaks = w.check('Page break between groups', false);
    const below = w.check('Summary below data', !s.outline?.summaryAbove);
    // the window floats beside the sheet, so it may be used after another sheet is showing
    const stillHere = () => {
      if (this.view.sheet !== s) return `Switch back to ${s.name} to add subtotals (this dialog was opened on that sheet).`;
      // (and the table may have grown or moved while it stayed open: looked for where it was found, not where the selection is now)
      return JSON.stringify(this.host.table(here)) === JSON.stringify(t) ? null : 'The table has changed since this window was opened. Close it and open Subtotal again.';
    };
    w.actions('Apply Subtotals', () => {
      const away = stillHere();
      if (away) return away;
      const picked = ticks.filter(([, b]) => b.checked).map(([c]) => c);
      if (!picked.length) return 'Select at least one column to add a subtotal to.';
      let out: Range | string = R;
      if (this.host.edit('Subtotal', (sh) => {
        out = addSubtotals(sh, R, { by: Number(by.value), fn: Number(fn.value), cols: picked, replace: replace.checked, pageBreaks: breaks.checked, above: !below.checked });
      }, () => (typeof out === 'string' ? R : out)) === false) return;
      if (typeof out === 'string') return out;
      this.view.select(out);
      return undefined;
    }, [['Remove All', () => {
      const away = stillHere();
      if (away) { w.error(away); return; }
      let out = R;
      if (this.host.edit('Remove Subtotals', (sh) => { out = removeSubtotals(sh, R); }, () => out) === false) return;
      w.close();
    }]]);
    w.show();
  }
}
