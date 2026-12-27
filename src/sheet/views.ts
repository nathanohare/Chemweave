// The View tab's settings kept with each sheet (Normal, Page Layout or Page Break Preview; gridlines
// and headings shown or hidden) and Custom Views: named snapshots of how the workbook was being
// looked at (which sheet, the zoom, hidden rows and columns, the filter, print settings), to go
// back to in one step. Saved to Excel as its own sheet views and custom views.

import type { Sheet, Workbook, Filter } from './workbook';
import { SHEET_PAPERS, type PageSetup } from './page-setup';
import { MAX_COLS, MAX_ROWS } from './refs';
import { openShownGroups } from './outline';

export type SheetLayoutView = 'normal' | 'pageLayout' | 'pageBreakPreview';

export interface SheetViewOpts {
  /** Unset: Normal. */
  layout?: 'pageLayout' | 'pageBreakPreview';
  /** False: gridlines hidden. */
  gridlines?: false;
  /** False: row numbers and column letters hidden. */
  headings?: false;
  /** False: the outline's buttons hidden (the outline stays). */
  outlineSymbols?: false;
  /** False: zeros show as empty cells. */
  zeros?: false;
  /** The zoom kept with the sheet (percent; unset 100). */
  zoom?: number;
}

/** A sheet as a custom view keeps it. */
export interface CustomSheetView {
  /** The sheet, by name. */
  sheet: string;
  hiddenRows: number[];
  /** Those of them that a filter left out (an Advanced Filter, or one of `filter`'s). */
  filteredRows?: number[];
  hiddenCols: number[];
  view: SheetViewOpts | null;
  filter?: Filter | null;
  pageSetup?: PageSetup | null;
  /** The active cell (row, column). */
  active?: [number, number];
}

export interface CustomView {
  name: string;
  /** Excel's id for it ({8-4-4-4-12}). */
  guid: string;
  /** The sheet showing. */
  activeSheet: string;
  /** Print settings kept (and put back) with the view. */
  printSettings: boolean;
  /** Hidden rows, columns and filter settings kept. */
  hiddenAndFilters: boolean;
  sheets: CustomSheetView[];
}

/** A new id in Excel's form. */
export function newGuid(): string {
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16).toUpperCase()).join('');
  return `{${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}}`;
}

const filteredRows = (s: Sheet): number[] => [...s.hiddenRows].filter(([, by]) => by === 'filter').map(([r]) => r).sort((a, b) => a - b);

/** How the workbook is being looked at now, as a custom view. */
export function captureView(wb: Workbook, name: string, opts: { printSettings: boolean; hiddenAndFilters: boolean; active?: (s: Sheet) => [number, number] | undefined }, guid = newGuid()): CustomView {
  return {
    name, guid, activeSheet: wb.sheet.name, printSettings: opts.printSettings, hiddenAndFilters: opts.hiddenAndFilters,
    sheets: wb.sheets.filter((s) => !s.dashboard).map((s) => ({
      sheet: s.name,
      hiddenRows: opts.hiddenAndFilters ? [...s.hiddenRows.keys()].sort((a, b) => a - b) : [],
      ...(opts.hiddenAndFilters ? { filteredRows: filteredRows(s) } : {}),
      hiddenCols: opts.hiddenAndFilters ? [...s.hiddenCols.keys()].sort((a, b) => a - b) : [],
      view: s.viewOpts ? { ...s.viewOpts } : null,
      ...(opts.hiddenAndFilters ? { filter: s.filter ? JSON.parse(JSON.stringify(s.filter)) as Filter : null } : {}),
      ...(opts.printSettings ? { pageSetup: s.pageSetup ? JSON.parse(JSON.stringify(s.pageSetup)) as PageSetup : null } : {}),
      ...(opts.active?.(s) ? { active: opts.active(s) } : {}),
    })),
  };
}

/** Put a custom view back (inside an edit). Returns the sheet to show, and the active cell of each sheet. */
export function applyView(wb: Workbook, v: CustomView): { sheet: Sheet | undefined; active: Map<Sheet, [number, number]> } {
  const active = new Map<Sheet, [number, number]>();
  for (const sv of v.sheets) {
    const s = wb.sheetNamed(sv.sheet);
    if (!s) continue;
    s.setViewOpts(sv.view ? { ...sv.view } : null);
    if (v.hiddenAndFilters) {
      if (sv.filter !== undefined) s.restoreFilter(sv.filter ? JSON.parse(JSON.stringify(sv.filter)) as Filter : null);
      const rows = new Set(sv.hiddenRows), cols = new Set(sv.hiddenCols);
      for (const r of [...s.hiddenRows.keys()]) if (!rows.has(r)) s.setRowHidden(r, false);
      // (a row a filter hid is hidden by the view from now on, unless the view keeps it as filtered out, or is an older one, with no such list, and the row is one of its own filter's, where that filters anything)
      const left = new Set(sv.filteredRows), own = sv.filteredRows || !Object.keys(s.filter?.conditions ?? {}).length ? null : s.filterRows();
      for (const r of rows) {
        if (s.hiddenRows.get(r) === 'filter' && !left.has(r) && !(own && r >= own.r1 && r <= own.r2)) s.setRowHidden(r, false);
        s.setRowHidden(r, true, left.has(r) ? 'filter' : undefined);
      }
      for (const c of [...s.hiddenCols.keys()]) if (!cols.has(c)) s.setColHidden(c, false);
      for (const c of cols) s.setColHidden(c, true);
      openShownGroups(s, 'row');
      openShownGroups(s, 'col');
    }
    if (v.printSettings && sv.pageSetup !== undefined) s.setPageSetup(sv.pageSetup ? JSON.parse(JSON.stringify(sv.pageSetup)) as PageSetup : null);
    if (sv.active) active.set(s, sv.active);
  }
  return { sheet: wb.sheetNamed(v.activeSheet), active };
}

/** Is this a block of cells inside a sheet, its corners in order? */
export function soundRange(v: unknown): boolean {
  const x = v as Record<string, unknown> | null, within = (n: unknown, m: unknown, past: number) => Number.isInteger(n) && Number.isInteger(m) && (n as number) >= 0 && (n as number) <= (m as number) && (m as number) < past;
  return !!x && typeof x === 'object' && !Array.isArray(x) && within(x.r1, x.r2, MAX_ROWS) && within(x.c1, x.c2, MAX_COLS);
}

/** Is this a custom view as this program keeps one? One read from a file is put back with no other check. */
export function soundView(v: unknown): v is CustomView {
  type Obj = Record<string, unknown>;
  const thing = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
  const num = (lo: number, hi: number) => (x: unknown) => typeof x === 'number' && x >= lo && x <= hi;
  const whole = (hi: number) => (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < hi;
  const row = whole(MAX_ROWS), col = whole(MAX_COLS);
  const list = (ok: (x: unknown) => boolean) => (x: unknown) => Array.isArray(x) && x.every(ok);
  const pair = (ok: (x: unknown) => boolean) => (x: unknown) => list(ok)(x) && (x as unknown[]).length === 2 && (x as number[])[0] <= (x as number[])[1];
  const range = soundRange;
  const words = (x: unknown) => thing(x) && Object.values(x).every((t) => t === undefined || typeof t === 'string');
  const flag = (x: unknown) => typeof x === 'boolean', off = (x: unknown) => x === undefined || x === false;
  const page: Partial<Record<keyof PageSetup, (x: unknown) => boolean>> = {
    paper: (x) => typeof x === 'string' && Object.hasOwn(SHEET_PAPERS, x), orientation: (x) => x === 'portrait' || x === 'landscape',
    margins: (x) => thing(x) && ['left', 'right', 'top', 'bottom', 'header', 'footer'].every((k) => num(0, 1000)(x[k])),
    scale: num(10, 400), fit: (x) => thing(x) && whole(32768)(x.wide) && whole(32768)(x.tall), printArea: list(range),
    titleRows: pair(row), titleCols: pair(col), rowBreaks: list(row), colBreaks: list(col),
    header: words, footer: words, firstHeader: words, firstFooter: words, even: words, firstPage: (x) => Number.isInteger(x), order: (x) => x === 'down' || x === 'over',
    paperCode: whole(2 ** 31), paperOwn: (x) => thing(x) && typeof x.width === 'string' && typeof x.height === 'string' && (x.code === undefined || whole(2 ** 31)(x.code)),
    differentFirst: flag, centerH: flag, centerV: flag, gridlines: flag, headings: flag,
  };
  const setup = (x: unknown) => thing(x) && (Object.keys(page) as (keyof PageSetup)[]).every((k) => x[k] === undefined || page[k]!(x[k]));
  const op = (x: unknown) => ['<', '<=', '>', '>=', '=', '<>'].includes(x as string), limit = (x: unknown) => typeof x === 'string' || Number.isFinite(x);
  const test = (x: unknown) => thing(x) && (x.kind === 'values' ? list((t) => typeof t === 'string')(x.allowed)
    : x.kind === 'compare' ? op(x.op) && limit(x.value) && (x.join === undefined ? true : (x.join === 'and' || x.join === 'or') && op(x.op2) && limit(x.value2))
    : x.kind === 'contains' ? typeof x.text === 'string'
    : x.kind === 'substructure' && thing(x.query) && Array.isArray(x.query.atoms) && Array.isArray(x.query.bonds));
  const look = (x: unknown) => thing(x) && (x.zoom === undefined || num(10, 400)(x.zoom)) && (x.layout === undefined || x.layout === 'pageLayout' || x.layout === 'pageBreakPreview')
    && [x.gridlines, x.headings, x.outlineSymbols, x.zeros].every(off);
  const no = (ok: (x: unknown) => boolean) => (x: unknown) => x === undefined || x === null || ok(x);
  return thing(v) && typeof v.name === 'string' && typeof v.guid === 'string' && typeof v.activeSheet === 'string' && flag(v.printSettings) && flag(v.hiddenAndFilters) && list((s) => thing(s)
    && typeof s.sheet === 'string' && list(row)(s.hiddenRows) && list(col)(s.hiddenCols) && (s.filteredRows === undefined || list(row)(s.filteredRows))
    && no(look)(s.view) && no((x) => thing(x) && range(x.range) && thing(x.conditions) && Object.entries(x.conditions).every(([c, t]) => col(Number(c)) && (t === undefined || t === null || test(t))))(s.filter)
    && no(setup)(s.pageSetup) && (s.active === undefined || (Array.isArray(s.active) && s.active.length === 2 && row(s.active[0]) && col(s.active[1]))))(v.sheets);
}

/** Custom views after a sheet is renamed (they name their sheets). */
export function renameInViews(list: CustomView[], from: string, to: string): CustomView[] {
  const low = from.toLowerCase();
  return list.map((v) => ({
    ...v,
    activeSheet: v.activeSheet.toLowerCase() === low ? to : v.activeSheet,
    sheets: v.sheets.map((s) => (s.sheet.toLowerCase() === low ? { ...s, sheet: to } : s)),
  }));
}
