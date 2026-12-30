// PivotTables on sheets: finding a PivotTable's records in the workbook, and writing its report
// into the cells (taking away the last one first), with the PivotCharts that chart it following.

import { MAX_BLOCK } from './args';
import type { Sheet, Workbook, CellStyle } from './workbook';
import { mergeStyle, valueInput } from './workbook';
import { Range, fitsOnSheet, rangesOverlap, inRange, rangeName, keyOf, rowOf, colOf } from './refs';
import { isRelativeName, nameBlock, nameTarget, resolveName, refersTo } from './names';
import { PivotTable, PivotSource, PivotReport, layoutPivot, sourceOf, pivotChartSeries, filePivot, fieldItems } from './pivot';
import type { Value } from './values';
import { formatValue } from './numfmt';
import type { Chart } from './chart';
import { DEFAULT_COL_W } from './layout';
import { cellHoldsContent } from './cell-holds';
import { inTheWay, inTheWayText } from './placement';
import { maxOf } from './values';

/** The sheet and block a PivotTable's source names (a reference, a table's name or a defined name). */
export function sourceRange(wb: Workbook, source: string, home: Sheet): { sheet: Sheet; range: Range } | string {
  const whole = source.trim().replace(/^=/, '');
  // (a name of one sheet's own, Data!Results: read as on that sheet)
  const own = sheetName(whole), at = own && wb.sheetNamed(own.sheet), text = at ? own.name : whole;
  if (at) home = at;
  const t = nameTarget(text);
  if (t) {
    const sheet = t.sheet ? wb.sheetNamed(t.sheet) : home;
    return sheet ? { sheet, range: t.range } : `There is no sheet called "${t.sheet}".`;
  }
  for (const s of at ? (wb.names.some((n) => n.sheet === at && n.name.toLowerCase() === text.toLowerCase()) ? [] : [at]) : wb.sheets) {
    const table = s.tables.find((x) => x.name.toLowerCase() === text.toLowerCase());
    if (table) return { sheet: s, range: { ...table.range, r2: table.totals ? table.range.r2 - 1 : table.range.r2 } };
  }
  const n = resolveName(wb.names, text, home);
  // (it has no cell of its own to count from: the records would be other cells than those a formula reads by the name)
  if (n && isRelativeName(n)) return `The name ${n.name} has references without $, so it isn't one block of cells. Add the $ in Name Manager.`;
  const nt = n ? nameBlock(n.formula) : null;
  if (nt) {
    const sheet = nt.sheet ? wb.sheetNamed(nt.sheet) : n?.sheet ?? home;
    // (whole columns or rows: as far as the cells in use)
    if (sheet) return { sheet, range: nameTarget(n!.formula) ? nt.range : sheet.clip(nt.range) ?? { ...nt.range, r2: nt.range.r1, c2: nt.range.c1 } };
  }
  return `The source "${source}" isn't a block of cells, a table or a name for one.`;
}

/** A name written with the sheet it belongs to, Data!Results or 'My Data'!Results; null for cells, and for one in another workbook. */
export function sheetName(text: string): { sheet: string; name: string } | null {
  const m = /^(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{M}\p{Nd}_.]*))!([\p{L}_\\][\p{L}\p{M}\p{Nd}_.?\\]*)$/u.exec(text);
  if (!m || nameTarget(text) || m[1]?.startsWith('[')) return null;
  return { sheet: m[1]?.replace(/''/g, "'") ?? m[2], name: m[3] };
}

/** Whether a source is a table's name with the sheet the table is on before it (Data!Runs), which means the table; not one of that sheet's own names. */
export function isTableOnSheet(wb: Workbook, own: { sheet: string; name: string }): boolean {
  const at = wb.sheetNamed(own.sheet), name = own.name.toLowerCase();
  return !!at && at.tables.some((t) => t.name.toLowerCase() === name) && !wb.names.some((n) => n.sheet === at && n.name.toLowerCase() === name);
}

/** How many rows of a source hold anything: whole columns stop at the last row in use. */
const rowsHeld = (s: Sheet, R: Range): number => Math.min(R.r2, s.lastRow) - R.r1 + 1;
/** Whether a source has more cells than are read at once. */
export const tooLarge = (s: Sheet, R: Range): boolean => rowsHeld(s, R) * (R.c2 - R.c1 + 1) > MAX_BLOCK;

/** What is wrong with a source's headings, if anything: whole columns, most of them empty, say so before every row of them is read. */
export const headsWrong = (s: Sheet, R: Range): string | null => { const got = sourceOf([...blockValues(s, { ...R, r2: R.r1 }), []]); return typeof got === 'string' ? got : null; };

/** A PivotTable's records, read from its source. */
export function readSource(wb: Workbook, pt: PivotTable, home: Sheet): PivotSource | string {
  const at = sourceRange(wb, pt.source, home);
  if (typeof at === 'string') return at;
  const { range: R } = at, rows = rowsHeld(at.sheet, R);
  if (tooLarge(at.sheet, R)) return `The source of ${pt.name} has ${rows.toLocaleString('en-US')} rows by ${(R.c2 - R.c1 + 1).toLocaleString('en-US')} columns, too many to read. Choose only the block that holds the data.`;
  const heads = headsWrong(at.sheet, R);
  if (heads) return heads;
  const block = blockValues(at.sheet, R);
  return sourceOf(block, blockFormats(at.sheet, at.range, block));
}

/** Each column's number format: that of its first number under the heading, as Excel takes a field's. */
function blockFormats(s: Sheet, R: Range, block: Value[][]): (string | undefined)[] {
  return (block[0] ?? []).map((_, c) => {
    const r = block.findIndex((row, i) => i > 0 && typeof row[c] === 'number');
    return r < 0 ? undefined : s.styleAt(R.r1 + r, R.c1 + c)?.numFmt;
  });
}

/** The values of a block of cells (stopping at the last row in use). */
export function blockValues(s: Sheet, R: Range): Value[][] {
  const r2 = Math.min(R.r2, Math.max(s.lastRow, R.r1));
  const out: Value[][] = [];
  for (let r = R.r1; r <= r2; r++) {
    const row: Value[] = [];
    for (let c = R.c1; c <= R.c2; c++) row.push(s.value(r, c));
    out.push(row);
  }
  return out;
}

/** The source of a selection, as a PivotTable keeps it: the block, with its sheet's name. */
export const sourceText = (sheet: Sheet, r: Range): string => refersTo(sheet.name, r);

/** Lay a PivotTable out from its source (or say why it can't be). */
export function reportOf(wb: Workbook, s: Sheet, pt: PivotTable): PivotReport | string {
  // (laid out from its records, its groups and calculated fields would be gone)
  if (filePivot(pt)?.grouped) return `${pt.name} has grouped or calculated fields from Excel, which can't be refreshed here. Refresh it in Excel.`;
  if (filePivot(pt)?.shows) return `${pt.name} has values shown as something Excel calculates (a running total, a rank, a difference), which can't be refreshed here. Refresh it in Excel.`;
  const src = readSource(wb, pt, s);
  if (typeof src === 'string') return src;
  return layoutPivot(pt, src);
}

/**
 * A changed PivotTable without the fields Excel made that its source doesn't have (groups of dates,
 * calculated fields), so it can be laid out here, and with no groups among a field's hidden items.
 */
export function withoutExcelFields(wb: Workbook, s: Sheet, pt: PivotTable): PivotTable {
  const made = pt.file?.made;
  if (!made || filePivot(pt)) return pt;
  const src = readSource(wb, pt, s);
  if (typeof src === 'string') return pt;
  const has = new Set(src.fields);
  const gone = new Set(made.filter((f) => !has.has(f)));
  const stays = (f: string) => !gone.has(f);
  const hidden: Record<string, string[]> = Object.create(null);
  for (const f of Object.keys(pt.hidden).filter(stays)) {
    const items = made.includes(f) ? new Set(fieldItems(src, f).flatMap((it) => [it.text, it.key])) : null;
    const list = items ? pt.hidden[f].filter((t) => items.has(t)) : pt.hidden[f];
    if (list.length) hidden[f] = list;
  }
  return {
    ...pt, rows: pt.rows.filter(stays), cols: pt.cols.filter(stays), filters: pt.filters.filter(stays), values: pt.values.filter((v) => stays(v.field)),
    hidden, ...(pt.descending ? { descending: pt.descending.filter(stays) } : {}),
  };
}

/** What laying a PivotTable out here took away of what Excel made for it (null when nothing). */
export const excelFieldsNote = (pt: PivotTable): string | null => {
  const made = pt.file?.made ? `no longer has its grouped or calculated fields from Excel (${pt.file.made.join(', ')})` : '';
  const shows = pt.file?.shows ? 'shows plain values now, not the running total, rank or difference it had from Excel' : '';
  return made || shows ? `${pt.name} ${[made, shows].filter(Boolean).join(', and ')}. Undo brings ${made ? 'them' : 'that'} back.` : null;
};

/** The cells a report fills at a PivotTable's place. */
export function reportRange(pt: PivotTable, rep: PivotReport): Range {
  const h = rep.cells.length, w = maxOf(rep.cells.map((r) => r.length), 1);
  return { r1: pt.at.row, c1: pt.at.col, r2: pt.at.row + Math.max(1, h) - 1, c2: pt.at.col + w - 1 };
}

/**
 * Why a report can't go where it would (null when it can): it would run into another
 * PivotTable, a table, merged cells or a data table, over the cells of its own source, or onto a dashboard. Cells with something in them are the
 * caller's to ask about (see `wouldCover`).
 */
export function placeProblem(s: Sheet, pt: PivotTable, R: Range): string | null {
  if (!fitsOnSheet(R)) return 'The PivotTable does not fit on the sheet: move it further up or to the left.';
  for (const other of s.pivots) {
    if (other.id === pt.id || !other.last) continue;
    if (rangesOverlap(other.last, R)) return `A PivotTable can't overlap another PivotTable (${other.name} is in ${rangeName(other.last)}).`;
  }
  const src = sourceRange(s.wb, pt.source, s);
  if (typeof src !== 'string' && src.sheet === s && rangesOverlap(src.range, R)) return 'The PivotTable would overlap its own source data. Choose a different location.';
  const way = inTheWay(s, R, { pivot: pt.id, last: pt.last });
  return way ? inTheWayText(way, 'The PivotTable') : null;
}

/** Do cells the report would fill (beyond its last report) have something in them? */
export function wouldCover(s: Sheet, pt: PivotTable, R: Range): boolean {
  for (const k of s.keysIn(R)) {
    if (!cellHoldsContent(s.cells.get(k))) continue;
    if (pt.last && inRange(pt.last, rowOf(k), colOf(k))) continue;
    return true;
  }
  // cells that show something with nothing stored in them: a property column's values, an array's spilled ones
  const mine = (a: Range) => !!pt.last && a.r1 >= pt.last.r1 && a.r2 <= pt.last.r2 && a.c1 >= pt.last.c1 && a.c2 <= pt.last.c2;
  for (const [c, d] of s.colDefs) {
    const col = { r1: d.firstRow, r2: s.lastDataRow, c1: c, c2: c };
    if (d.firstRow <= s.lastDataRow && rangesOverlap(col, R) && !mine(col)) return true;
  }
  for (const sp of s.spills.values()) if (rangesOverlap(sp, R) && !mine(sp)) return true;
  return false;
}

/**
 * Write a PivotTable's report into its sheet (inside an edit), taking away the last one, and
 * point its PivotCharts at the new cells. Returns the PivotTable as kept (with where the report
 * now is), or why it couldn't be laid out.
 */
export function writePivot(s: Sheet, pt: PivotTable): PivotTable | string {
  const rep = reportOf(s.wb, s, pt);
  if (typeof rep === 'string') return rep;
  const R = reportRange(pt, rep);
  if (!fitsOnSheet(R)) return 'The PivotTable does not fit on the sheet: move it further up or to the left.';
  if (pt.last) s.clear(pt.last, 'all', true);
  // cells the person agreed to cover (outside the last report) lose their contents too, so none shows through a blank
  // report cell; their formats and notes are not the report's to take (the person was asked about contents only)
  s.clear(R, 'contents');
  // each cell's look: the styles that cover it, in order
  const looks = new Map<number, CellStyle>();
  for (const st of rep.styles) {
    for (let r = st.r1; r <= st.r2; r++) for (let c = st.c1; c <= st.c2; c++) {
      const k = keyOf(r, c);
      looks.set(k, mergeStyle(looks.get(k), st.style) ?? {});
    }
  }
  rep.cells.forEach((row, r) => row.forEach((v, c) => {
    const style = looks.get(keyOf(r, c));
    const input = v === null ? undefined : valueInput(v);
    if (input === undefined && !style) return;
    s.setCell(pt.at.row + r, pt.at.col + c, { input: input || undefined, style: style && Object.keys(style).length ? style : undefined });
  }));
  // columns wide enough for the labels and numbers (Excel's "Autofit column widths on update"; never narrower)
  for (let c = 0; c <= R.c2 - R.c1; c++) {
    let chars = 0;
    rep.cells.forEach((row, r) => {
      const v = row[c];
      if (v === null || v === undefined || r < rep.filterRows - 1) return;
      // (read from each cell's look worked out above, not by searching every style for each cell)
      const look = looks.get(keyOf(r, c)), indent = look?.indent ?? 0;
      // (a date or percentage among the headings is as wide as it shows)
      const label = typeof v === 'number' && look?.numFmt && (r < rep.body.row || c < rep.body.col) ? formatValue(v, look.numFmt).text : null;
      chars = Math.max(chars, (label !== null ? label.length : typeof v === 'number' ? Math.min(11, String(Math.round(v * 100) / 100).length) : String(v).length) + indent * 1.3);
    });
    const want = Math.min(300, Math.ceil(chars * 7.5 + 14));
    const col = R.c1 + c;
    if (want > (s.colWidths.get(col) ?? DEFAULT_COL_W)) s.setColWidth(col, want);
  }
  // (laid out here, it is no longer the one in the file it came from)
  const { file: _file, ...own } = pt;
  const kept: PivotTable = { ...own, last: R };
  s.setPivots(s.pivots.some((p) => p.id === pt.id) ? s.pivots.map((p) => (p.id === pt.id ? kept : p)) : [...s.pivots, kept]);
  // PivotCharts on any sheet that chart this report (PivotTable ids are the workbook's own)
  const series = pivotChartSeries(rep, pt.at, s.name, kept);
  for (const sh of s.wb.sheets) {
    if (!sh.charts.some((c) => c.pivot === pt.id)) continue;
    sh.setCharts(sh.charts.map((c) => (c.pivot === pt.id ? pivotChart(c, series) : c)));
  }
  return kept;
}

/** A PivotChart with its series pointed at the report's cells (keeping each series' own look where it matches). */
export function pivotChart(c: Chart, series: { name: string; x: string; y: string }[]): Chart {
  return {
    ...c,
    series: series.map((sr, i) => {
      // (two series can have one name, the number 1's and the text "1"'s: the first of a name takes the first's look, and so on)
      const nth = series.slice(0, i).filter((x) => x.name === sr.name).length;
      const was = c.series.filter((x) => x.name === sr.name)[nth] ?? c.series[i];
      return { ...(was ?? {}), name: sr.name, x: sr.x, y: sr.y };
    }),
  };
}

/** Write the records behind a number (Show Details) into a new sheet, headings first, each field's numbers in its source's format. */
export function writeDetails(s: Sheet, rows: Value[][], formats?: (string | undefined)[]): void {
  rows.forEach((row, r) => row.forEach((v, c) => {
    const input = v === null ? undefined : valueInput(v);
    const numFmt = r > 0 && typeof v === 'number' ? formats?.[c] : undefined;
    if (input || r === 0) s.setCell(r, c, { input: input || undefined, style: r === 0 ? { bold: true, fill: '#dde6f4' } : numFmt ? { numFmt } : undefined });
  }));
}

/** Take a PivotTable away (Clear All): its report's cells and itself. PivotCharts become ordinary charts. */
export function removePivot(s: Sheet, pt: PivotTable): void {
  if (pt.last) s.clear(pt.last, 'all', true);
  s.setPivots(s.pivots.filter((p) => p.id !== pt.id));
  for (const sh of s.wb.sheets) {
    if (!sh.charts.some((c) => c.pivot === pt.id)) continue;
    sh.setCharts(sh.charts.map((c) => {
      if (c.pivot !== pt.id) return c;
      const { pivot: _p, ...rest } = c;
      return rest;
    }));
  }
}

/** The PivotTable whose report includes a cell. */
export function pivotAt(s: Sheet, row: number, col: number): PivotTable | undefined {
  return s.pivots.find((p) => p.last && inRange(p.last, row, col));
}
