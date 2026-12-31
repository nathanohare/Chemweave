// A query's results in a sheet, as Excel's Close & Load puts them: a table (Format as Table)
// named after the query, the header row holding the column names. Refresh writes the new results
// over the old, growing or shrinking the table, and keeps the formatting of the cells it covers.
// Columns added to the table by hand (a column of structures drawn from its SMILES) are kept, as
// Excel keeps them: they stay beside the query column they followed.

import type { ColumnDef, Sheet, Workbook } from './workbook';
import { valueInput } from './workbook';
import { type Range, MAX_ROWS, MAX_COLS, inRange, rangesOverlap, within, rangeName, sameRange, rowOf, colOf } from './refs';
import { isError, type Value } from './values';
import { numberWithUnit } from './units';
import { mapRefs, shiftFormula, type RefToken } from './formula';
import { copyNote } from './notes';
import { cellHoldsContent } from './cell-holds';
import { inTheWay } from './placement';
import { newTable, DEFAULT_TABLE_STYLE, type TableDef } from './table-styles';
import { tableNameFor, type QTable, type Query } from './query';

/** How a loaded date column shows (ISO dates read the same everywhere). */
export const DATE_FORMAT = 'yyyy-mm-dd';
export const DATETIME_FORMAT = 'yyyy-mm-dd hh:mm:ss';
const PERCENT_FORMAT = '0.00%';
const FORMAT_OF = { date: DATE_FORMAT, datetime: DATETIME_FORMAT, percent: PERCENT_FORMAT } as const;

/** The table a query loads into, and its sheet. */
export function queryTable(wb: Workbook, q: Query): { sheet: Sheet; table: TableDef } | null {
  if (!q.table) return null;
  const low = q.table.toLowerCase();
  for (const sheet of wb.sheets) {
    const table = sheet.tables.find((t) => t.name.toLowerCase() === low);
    if (table) return { sheet, table };
  }
  return null;
}

/** The query that loads into a table, if any. */
export function queryOfTable(wb: Workbook, t: TableDef): Query | undefined {
  const low = t.name.toLowerCase();
  return wb.queries.find((q) => q.table?.toLowerCase() === low);
}

/** Every table name in the workbook (table names are the workbook's, not a sheet's). */
export function tableNames(wb: Workbook): string[] {
  return [...wb.sheets.flatMap((s) => s.tables.map((t) => t.name)), ...wb.names.map((n) => n.name)];
}

/**
 * The cells a result takes from its top left cell: a header row, then a row for each record (and
 * `added` columns kept beside them), and the totals row under them when the table has one.
 */
export function resultRange(at: { row: number; col: number }, t: QTable, added = 0, totals = false): Range {
  return { r1: at.row, c1: at.col, r2: at.row + Math.max(1, t.rows.length) + (totals ? 1 : 0), c2: at.col + Math.max(1, t.cols.length) - 1 + added };
}

const headKey = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().toLowerCase() : '');

/** A column's header in a table: in its header row, or kept with the table when that row was deleted. */
const headAt = (s: Sheet, t: TableDef, c: number): string => headKey(t.header ? s.value(t.range.r1, c) : t.columns?.[c - t.range.c1]?.name);

/**
 * The columns of a query's table that were added by hand, which a refresh keeps: those whose
 * header isn't one of the query's columns (the ones it loaded last, and the new results'). A new
 * result column with the header of a column made by hand doesn't take that column over: the hand's
 * column is kept (and given a numbered header, as Excel does for repeats). For a
 * query that doesn't know what it loaded (from an older file), only columns holding structures or
 * formulas, which a query never loads. Each comes with the header of the query column it follows
 * that is still in the results ('' for the start of the table).
 */
export function addedColumns(s: Sheet, own: TableDef, t: QTable, q: Query): { col: number; after: string }[] {
  const O = own.range;
  const fresh = new Set(t.cols.map(headKey));
  const loaded = q.loaded ? new Set(q.loaded.map(headKey)) : null;
  const out: { col: number; after: string }[] = [];
  let after = '';
  for (let c = O.c1; c <= O.c2; c++) {
    const h = headAt(s, own, c);
    // a query column: one it loaded last, or (an older file that can't say) any in the new results; when it
    // knows what it loaded, a header new to the results over a column made by hand is the hand's
    if (fresh.has(h) && h && (!loaded || loaded.has(h))) { after = h; continue; }
    if (loaded ? loaded.has(h) && h : !madeByHand(s, own, c)) continue;
    out.push({ col: c, after });
  }
  return out;
}

/** What puts a heading in its cell: its words, in a column of milligrams too, where "5 g" is not 5000. */
const headingInput = (v: Value): string => (typeof v === 'string' && numberWithUnit(v) ? `'${v}` : valueInput(v));

/** A table's first record row: the one under its headers, or its first where the header row was deleted. */
const firstRecord = (t: TableDef): number => t.range.r1 + (t.header ? 1 : 0);

/** Whether a table column holds something a query never loads: a structure, a formula or a property column. */
function madeByHand(s: Sheet, own: TableDef, c: number): boolean {
  const O = own.range;
  // a property column (Chemistry ▸ Insert Property Column) is one too
  if (ownDef(s, O, c)) return true;
  for (let r = firstRecord(own); r <= Math.min(O.r2, s.lastRow); r++) {
    const cell = s.cell(r, c);
    if (cell?.structure || cell?.input?.startsWith('=')) return true;
  }
  return false;
}

/** Why a result is too large for a sheet (rows or columns past the edge), or null. */
export function sizeProblem(R: Range): string | null {
  if (R.r2 >= MAX_ROWS) { const n = R.r2 - R.r1; return `The results (${n.toLocaleString('en-US')} row${n === 1 ? '' : 's'}) go past the last row of the sheet from here.`; }
  if (R.c2 >= MAX_COLS) return 'The results have more columns than fit on the sheet.';
  return null;
}

/** Why a result can't go there (another table, a PivotTable or merged cells in the way), or null. */
export function loadProblem(s: Sheet, R: Range, own: TableDef | null): string | null {
  const size = sizeProblem(R);
  if (size) return size;
  const way = inTheWay(s, R, { table: own?.id });
  if (!way) return null;
  if (way.what === 'dashboard') return 'Results can\'t go on a dashboard sheet.';
  const what = way.what === 'pivot' ? 'a PivotTable' : way.what === 'merge' ? 'merged cells' : way.what === 'array' ? 'the cells of a spilled array' : 'a data table';
  return `The results (${rangeName(R)}) would overlap ${way.what === 'table' ? `table ${way.name}. Move the table or load the query elsewhere` : what}.`;
}

/**
 * Do the results cover cells in use outside the table they replace? With the query's results (`t`, `q`), a note there that
 * writing them takes away counts too: one where a column added by hand goes, or a Total Row.
 */
export function wouldCover(s: Sheet, R: Range, own: TableDef | null, t?: QTable, q?: Query): boolean {
  if (own && t && q && s.notes.size) {
    const added = keptMoves(R.c1, t, addedColumns(s, own, t, q)).moves, cleared = new Set(added.filter((m) => m.from !== m.to || !own.header).map((m) => m.to));
    for (const k of s.notes.keys()) {
      const r = rowOf(k), c = colOf(k);
      if (inRange(R, r, c) && !inRange(own.range, r, c) && (cleared.has(c) || (own.totals && r === R.r2))) return true;
    }
  }
  const r2 = Math.min(R.r2, s.lastRow), c2 = Math.min(R.c2, s.lastCol);
  for (let r = R.r1; r <= r2; r++) {
    for (let c = R.c1; c <= c2; c++) {
      if (own && inRange(own.range, r, c)) continue;
      if (cellHoldsContent(s.cell(r, c))) return true;
    }
  }
  // a property column there (its formula fills cells with nothing stored in them) is in use too
  for (const [c, d] of s.colDefs) {
    // (the table's own property columns aside; one in its columns starting below it is another's)
    if (c < R.c1 || c > R.c2 || (own && c >= own.range.c1 && c <= own.range.c2 && d.firstRow <= own.range.r2)) continue;
    if (d.firstRow <= R.r2 && Math.max(d.firstRow, R.r1) <= s.lastDataRow) return true;
  }
  // and the cells an array spills into (from a formula outside the results, or inside them but
  // spilling out: only its own cell holds anything)
  for (const sp of s.spills.values()) if (rangesOverlap(sp, R) && !(own && within(sp, own.range))) return true;
  return false;
}

/**
 * Would writing the results put a property column kept with the table (one added by hand) where another
 * table's stands? A sheet column has one property column, however far down it starts, and the kept columns
 * move when the results' columns do, so one below the table can be replaced without a cell of it covered.
 */
export function wouldReplaceProperty(s: Sheet, at: { row: number; col: number }, t: QTable, own: TableDef | null, q: Query): boolean {
  if (!own || !s.colDefs.size) return false;
  const O = own.range;
  return keptMoves(at.col, t, addedColumns(s, own, t, q)).moves.some(({ from, to }) => {
    if (from === to || !ownDef(s, O, from)) return false;
    const there = s.colDefs.get(to);
    // (one of the table's own there moves too, or goes with its column)
    return !!there && (to < O.c1 || to > O.c2 || there.firstRow > O.r2);
  });
}

/** The property column in one of the table's columns (`O`), unless it starts below the table: that one is another table's. */
function ownDef(s: Sheet, O: Range, c: number): ColumnDef | undefined {
  const d = s.colDefs.get(c);
  return d && d.firstRow <= O.r2 ? d : undefined;
}

/** Where each column goes from a table's first column `c1`: the query's in order (`place`), each added one after the query column it followed. */
function keptMoves(c1: number, t: QTable, added: { col: number; after: string }[]): { place: number[]; moves: { from: number; to: number }[] } {
  const place: number[] = [];
  const moves: { from: number; to: number }[] = [];
  let next = c1;
  const addAfter = (h: string) => { for (const a of added) if (a.after === h) moves.push({ from: a.col, to: next++ }); };
  addAfter('');
  const seen = new Set<string>();
  for (const name of t.cols.length ? t.cols : ['Column1']) {
    place.push(next++);
    const h = headKey(name);
    if (h && !seen.has(h)) { seen.add(h); addAfter(h); }
  }
  return { place, moves };
}

/** Is block `a` inside block `b`? */

/** Would refreshing a shorter result drop hand-added data in columns added to `own` by hand? */
export function wouldTrimAdded(s: Sheet, own: TableDef | null, t: QTable, q: Query): boolean {
  if (!own) return false;
  const oldDataEnd = own.totals ? own.range.r2 - 1 : own.range.r2;
  const newDataEnd = firstRecord(own) + Math.max(1, t.rows.length) - 1;
  if (newDataEnd >= oldDataEnd) return false;
  const added = addedColumns(s, own, t, q);
  if (!added.length) return false;
  const last = Math.min(oldDataEnd, s.lastRow);
  for (const { col } of added) {
    // a formula filled down the column (the same as the first record's, moved to its row) is
    // worked out again for the rows that stay: only what was typed or drawn there is lost
    let first: { row: number; text: string } | null = null;
    for (let r = firstRecord(own); r <= newDataEnd && !first; r++) {
      const inp = s.cell(r, col)?.input;
      if (inp?.startsWith('=')) first = { row: r, text: inp };
    }
    for (let r = newDataEnd + 1; r <= last; r++) {
      const c = s.cell(r, col);
      if (!cellHoldsContent(c)) continue;
      const filled = !!first && !!c!.input?.startsWith('=') && shiftFormula(first.text, r - first.row, 0) === c!.input;
      if (!filled || cellHoldsContent({ ...c!, input: undefined })) return true;
    }
  }
  if (s.notes.size) {
    const cols = new Set(added.map((a) => a.col));
    for (const k of s.notes.keys()) {
      const r = rowOf(k);
      if (r > newDataEnd && r <= oldDataEnd && cols.has(colOf(k))) return true;
    }
  }
  return false;
}

/**
 * Write a query's results (inside an edit): over the table it loaded into before (`own`), or as
 * a new table with its top left cell at `at`. Returns the table, the query's columns (for the
 * query's `loaded`), and how many values were errors (left blank, as Power Query loads them).
 */
export function writeResult(s: Sheet, at: { row: number; col: number }, t: QTable, own: TableDef | null, q: Query): { table: TableDef; cols: string[]; errors: number; formats: { col: string; kind: 'date' | 'datetime' | 'percent' }[] } {
  const added = own ? addedColumns(s, own, t, q) : [];
  const R = resultRange(at, t, added.length, !!own?.totals);
  // a table with a Total Row keeps it, under the new records: what it held (its label and its
  // SUBTOTAL formulas, which are made to cover the new records), copied before the rows are cleared
  const totalsRow = own?.totals ? own.range.r2 : null;
  const totals = totalsRow !== null ? s.copy({ r1: totalsRow, c1: own!.range.c1, r2: totalsRow, c2: own!.range.c2 }) : null;
  // the old table's headers, read before the header row is written over
  const oldHeads = new Map<number, string>();
  if (own) for (let c = own.range.c1; c <= own.range.c2; c++) oldHeads.set(c, headAt(s, own, c));
  // the records' last row (the row before the totals row)
  const dataEnd = own?.totals ? R.r2 - 1 : R.r2;
  let errors = 0;
  const cols = t.cols.length ? t.cols : ['Column1'];
  // where each column goes (`place`: the sheet column of query column j)
  const { place, moves } = keptMoves(R.c1, t, added);
  // the added columns' cells (as many rows as the new table has), and their widths
  // (a property column goes as a property column: its formula, which then reaches the new records too,
  // and only the cells typed over it as cells; copied as they show, it would be a column of fixed formulas)
  // where each column of the old table went (a query column by its header, an added one by its move): a
  // formula in a kept column (a property column's, or one typed in a cell) reads the same column as before,
  // wherever it now is; one reading a column the results no longer have shows #REF!, never another column
  const colTo = new Map<number, number>();
  if (own) {
    for (let c = own.range.c1; c <= own.range.c2; c++) {
      const h = oldHeads.get(c) ?? '';
      const j = h ? cols.findIndex((name) => headKey(name) === h) : -1;
      if (j >= 0) colTo.set(c, place[j]);
    }
    for (const m of moves) colTo.set(m.from, m.to);
  }
  // how far down the records go: a table whose header row was deleted has it back above them
  const down = own ? R.r1 + 1 - firstRecord(own) : 0;
  const follow = (input: string): string => (own ? followColumns(input, own.range, colTo, down, s.name) : input);
  const kept = moves.map((m) => {
    const B: Range = { r1: own!.range.r1, c1: m.from, r2: Math.min(own!.totals ? own!.range.r2 - 1 : own!.range.r2, dataEnd - down), c2: m.from };
    const block = s.copy(B);
    const def = ownDef(s, own!.range, m.from);
    if (def) {
      for (let r = B.r1; r <= B.r2; r++) {
        if (!s.defAt(r, m.from)) continue;
        const style = s.cell(r, m.from)?.style;
        if (block.cells[r - B.r1]) block.cells[r - B.r1][0] = style ? { style } : undefined;
        if (block.shown?.[r - B.r1]) block.shown[r - B.r1][0] = undefined;
      }
    }
    for (const line of block.cells) {
      const cell = line?.[0];
      if (cell?.input?.startsWith('=')) line[0] = { ...cell, input: follow(cell.input) };
    }
    return { ...m, head: own!.header ? s.value(own!.range.r1, m.from) : own!.columns?.[m.from - own!.range.c1]?.name ?? null, block, def: def && { ...def, formula: follow(def.formula) }, width: s.colWidths.get(m.from) };
  });
  // what the old table covered and the new one doesn't is emptied
  if (own) {
    const O = own.range;
    if (O.r2 > R.r2) s.clear({ r1: R.r2 + 1, c1: O.c1, r2: O.r2, c2: O.c2 }, 'all', true);
    if (O.c2 > R.c2) s.clear({ r1: O.r1, c1: R.c2 + 1, r2: Math.min(O.r2, R.r2), c2: O.c2 }, 'all', true);
    s.clear({ r1: O.r1, c1: O.c1, r2: Math.min(O.r2, R.r2), c2: Math.min(O.c2, R.c2) }, 'contents');
    // the old totals row's own look (bold totals) doesn't stay on the record that takes its place
    if (own.totals && O.r2 <= R.r2) s.clear({ r1: O.r2, c1: O.c1, r2: O.r2, c2: Math.min(O.c2, R.c2) }, 'all', true);
  }
  // (the property columns are taken off first: one moving onto another's old place must not lose its own)
  for (const k of kept) if (k.def) s.setColDef(k.from, undefined);
  for (const k of kept) {
    if (k.from !== k.to || !own!.header) s.clear({ r1: R.r1, c1: k.to, r2: R.r2, c2: k.to }, 'all', true);
    s.paste({ row: own!.range.r1 + down, col: k.to }, { ...k.block, origin: null, moved: true, from: k.block.from });
    if (!own!.header) s.setInput(R.r1, k.to, headingInput(k.head));
    if (k.from !== k.to && k.width !== undefined) s.setColWidth(k.to, k.width);
  }
  for (const k of kept) if (k.def) s.setColDef(k.to, { ...k.def, firstRow: k.def.firstRow + down });
  // a kept column whose header is now also a query column's gets a numbered one: a table's headers are all different
  // (the names in use are taken first, so only the column that clashes is renamed, and to a name nobody has)
  const heads = new Set(cols.map(headKey));
  const clashing = kept.filter((k) => { const h = headKey(k.head); return h && heads.has(h); });
  for (const k of kept) if (!clashing.includes(k)) heads.add(headKey(k.head));
  for (const k of clashing) {
    const name = String(k.head).trim();
    let n = 2;
    while (heads.has(headKey(`${name}${n}`))) n++;
    heads.add(headKey(`${name}${n}`));
    s.setInput(R.r1, k.to, headingInput(`${name}${n}`));
  }
  cols.forEach((name, j) => s.setInput(R.r1, place[j], headingInput(name)));
  t.rows.forEach((row, i) => {
    for (let j = 0; j < cols.length; j++) {
      let v: Value = row[j] ?? null;
      if (isError(v)) { errors++; v = null; }
      const r = R.r1 + 1 + i, c = place[j];
      if (v === null) { if (s.cell(r, c)?.input || s.cell(r, c)?.structure) s.setInput(r, c, ''); continue; }
      s.setInput(r, c, valueInput(v));
    }
  });
  // dates and percentages show as such; a column the last load showed so and that no longer is one shows 42 as 42
  // (the format that load gave it goes, a format chosen by hand stays)
  const prior = new Map((q.formats ?? []).map((x) => [headKey(x.col), x.kind]));
  const formats: { col: string; kind: 'date' | 'datetime' | 'percent' }[] = [];
  // (with no records, no column shows as one: a format left on the empty row would be nobody's at the next
  // refresh when the columns have changed places, and show a number as a date)
  cols.forEach((_, j) => {
    const k = t.rows.length ? t.types[j] : null;
    if (k !== 'date' && k !== 'datetime' && k !== 'percent') {
      const was = prior.get(oldHeads.get(place[j]) ?? '') ?? prior.get(headKey(cols[j]));
      if (!was) return;
      const fmt = FORMAT_OF[was];
      let from = -1;
      for (let r = R.r1 + 1; r <= dataEnd + 1; r++) {
        const hit = r <= dataEnd && s.cell(r, place[j])?.style?.numFmt === fmt;
        if (hit && from < 0) from = r;
        if (!hit && from >= 0) { s.patchStyle({ r1: from, c1: place[j], r2: r - 1, c2: place[j] }, { numFmt: undefined }); from = -1; }
      }
      return;
    }
    formats.push({ col: cols[j], kind: k });
    s.patchStyle({ r1: R.r1 + 1, c1: place[j], r2: dataEnd, c2: place[j] }, { numFmt: FORMAT_OF[k] });
  });
  if (totals && totalsRow !== null) {
    // the old totals row's cells go to the new last row, each in the column its query column
    // (or added column) went to; a reference to the old records in a column becomes one to the new
    const O = own!.range;
    const toCol = new Map<number, number>();
    for (let c = O.c1; c <= O.c2; c++) {
      const h = oldHeads.get(c) ?? '';
      const j = cols.findIndex((name) => headKey(name) === h && h !== '');
      if (j >= 0) toCol.set(c, place[j]);
    }
    for (const m of moves) toCol.set(m.from, m.to);
    s.clear({ r1: R.r2, c1: R.c1, r2: R.r2, c2: R.c2 }, 'all', true);
    // formulas go with their columns (a column the results no longer have takes its total with
    // it); the label in the first column ("Total") stays in the first column, unless a moved
    // formula now sits there, when it goes with its own column
    const cellOf = (from: number) => totals.cells[0]?.[from - O.c1];
    const isLabel = (from: number) => { const c = cellOf(from); return from === O.c1 && !c?.input?.startsWith('='); };
    const placed = new Map<number, number>();
    for (const [from, to] of toCol) if (!isLabel(from)) placed.set(from, to);
    if (isLabel(O.c1)) {
      const taken = new Set([...placed].filter(([from]) => cellOf(from)?.input || totals.notes?.[0]?.[from - O.c1]).map(([, to]) => to));
      const to = !taken.has(R.c1) ? R.c1 : toCol.get(O.c1);
      if (to !== undefined && !taken.has(to)) placed.set(O.c1, to);
    }
    for (const [from, to] of placed) {
      const cell = cellOf(from);
      let input = cell?.input;
      if (input?.startsWith('=')) {
        // (all the records of one or more columns are all the new ones; any other cell of the table follows its
        // column, and the totals row its row)
        input = mapRefs(input, (x) => {
          const b = x.b ?? x.a, next = followSpan(x, O, toCol, down, s.name);
          if (next.broken || x.kind === 'cols' || (x.sheet && x.sheet.toLowerCase() !== s.name.toLowerCase()) || Math.min(x.a.col, b.col) < O.c1 || Math.max(x.a.col, b.col) > O.c2) return next;
          if (Math.min(x.a.row, b.row) === firstRecord(own!) && Math.max(x.a.row, b.row) === O.r2 - 1 && (x.b || x.a.col === from)) return { ...next, kind: 'range', a: { ...next.a, row: R.r1 + 1 }, b: { ...(next.b ?? next.a), row: Math.max(R.r1 + 1, dataEnd) } };
          // (a record the results no longer have)
          if (Math.max(x.a.row, b.row) < O.r2 && Math.max(next.a.row, (next.b ?? next.a).row) > dataEnd) return Math.min(next.a.row, (next.b ?? next.a).row) > dataEnd ? { ...next, broken: true } : next.a.row > dataEnd ? { ...next, a: { ...next.a, row: dataEnd } } : { ...next, b: { ...next.b!, row: dataEnd } };
          return x.a.row === O.r2 && b.row === O.r2 ? { ...next, a: { ...next.a, row: R.r2 }, b: next.b ? { ...next.b, row: R.r2 } : undefined } : next;
        });
      }
      if (cell?.input || cell?.style) s.setCell(R.r2, to, { input, style: cell.style });
      const note = totals.notes?.[0]?.[from - O.c1];
      if (note) s.setNote(R.r2, to, copyNote(note));
    }
  }
  let table: TableDef;
  if (own) {
    // (the results come with their headers: a table whose header row was deleted has one again)
    table = { ...own, range: R, header: true };
    s.setTables(s.tables.map((x) => (x.id === own.id ? table : x)));
    if (s.filter && sameRange(s.filter.range, own.range)) s.setFilter({ range: R, conditions: {} });
    else if (!s.filter && !own.header && !own.noFilter) s.setFilter({ range: R, conditions: {} });
  } else {
    const name = tableNameFor(q.name, tableNames(s.wb));
    table = { ...newTable(R, s.tables, DEFAULT_TABLE_STYLE, true), name };
    s.setTables([...s.tables, table]);
    if (!s.filter) s.setFilter({ range: R, conditions: {} });
  }
  return { table, cols, errors, formats };
}

/**
 * A formula of a column kept on refresh, reading the table's columns where they now are: each
 * reference on this sheet to a column of the old table (`O`) goes to the column `colTo` gives it, and
 * its rows inside the table move with the table (`dr`). A reference to a column that is gone, or a
 * range whose columns no longer sit side by side in order, is broken (#REF!), as Excel shows a
 * reference to deleted cells. References outside the table stay as they are: to cells above or below
 * it (whole columns aside), and ranges reaching past its first or last column.
 */
export function followColumns(input: string, O: Range, colTo: Map<number, number>, dr: number, sheetName: string): string {
  let changed = false;
  const out = mapRefs(input, (x) => {
    const next = followRef(x, O, colTo, dr, sheetName);
    if (next !== x && (next.broken || next.a.col !== x.a.col || next.a.row !== x.a.row || next.b?.col !== x.b?.col || next.b?.row !== x.b?.row)) changed = true;
    return next;
  });
  return changed ? out : input;
}

/**
 * A reference of a Total Row as followRef gives it; but a range over several columns is all of them where they went, in any
 * order and with new columns between them, as Excel's ranges grow and shrink with their columns. It is broken only where none
 * is left or another of the old columns is among them now.
 */
function followSpan(x: RefToken, O: Range, colTo: Map<number, number>, dr: number, sheetName: string): RefToken {
  const next = followRef(x, O, colTo, dr, sheetName);
  if (x.broken || !next.broken || !x.b || x.a.col === x.b.col) return next;
  const lo = Math.min(x.a.col, x.b.col), hi = Math.max(x.a.col, x.b.col);
  const moved = [...colTo].filter(([from]) => from >= lo && from <= hi);
  if (!moved.length) return next;
  const first = moved.reduce((a, [, to]) => Math.min(a, to), MAX_COLS), last = moved.reduce((a, [, to]) => Math.max(a, to), 0);
  if ([...colTo].some(([from, to]) => (from < lo || from > hi) && to >= first && to <= last)) return next;
  // (its rows go as those of one of its columns)
  const [col] = moved[0], one = followRef({ ...x, a: { ...x.a, col }, b: { ...x.b, col } }, O, colTo, dr, sheetName);
  return { ...one, a: { ...one.a, col: first }, b: { ...one.b!, col: last } };
}

/** One reference as followColumns reads it: as it was, where it goes, or broken. */
function followRef(x: RefToken, O: Range, colTo: Map<number, number>, dr: number, sheetName: string): RefToken {
  if (x.broken || (x.sheet && x.sheet.toLowerCase() !== sheetName.toLowerCase())) return x;
  const b = x.b ?? x.a;
  const lo = Math.min(x.a.col, b.col), hi = Math.max(x.a.col, b.col);
  if (hi < O.c1 || lo > O.c2) return x;
  // cells above or below the table (a constant under a query column) are not the table's
  if (x.kind !== 'cols' && (Math.max(x.a.row, b.row) < O.r1 || Math.min(x.a.row, b.row) > O.r2)) return x;
  // a range reaching past the table's columns is not one of its columns: it stays as it is
  if (lo < O.c1 || hi > O.c2) return x;
  // every column the reference spans must have gone to a run of columns in the same order
  let ok = true;
  const first = colTo.get(lo);
  for (let c = lo; ok && c <= hi; c++) ok = first !== undefined && colTo.get(c) === first + (c - lo);
  const rowIn = (r: number) => x.kind !== 'cols' && r >= O.r1 && r <= O.r2;
  const move = (c: typeof x.a) => ({ ...c, col: colTo.get(c.col) ?? c.col, row: rowIn(c.row) ? c.row + dr : c.row });
  return ok ? { ...x, a: move(x.a), b: x.b ? move(x.b) : undefined } : { ...x, broken: true };
}

/** Column widths for a new load: wide enough for the header and the first rows' text, within reason. */
export function fitWidths(s: Sheet, at: { row: number; col: number }, t: QTable): void {
  t.cols.forEach((name, j) => {
    let chars = name.length + 3;
    for (const row of t.rows.slice(0, 100)) {
      const v = row[j];
      const len = typeof v === 'string' ? v.length : typeof v === 'number' ? (t.types[j] === 'date' ? 10 : t.types[j] === 'datetime' ? 19 : String(v).length) : 5;
      chars = Math.max(chars, len);
    }
    const px = Math.min(300, Math.max(64, Math.round(chars * 7.5 + 10)));
    if (px > 70) s.setColWidth(at.col + j, px);
  });
}
