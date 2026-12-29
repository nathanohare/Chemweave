// Finding this program's own data in an Excel file again after Excel moved the cells about.
//
// What only this program reads (structures, property columns, chemistry formulas) is kept in a
// custom XML part, by row and column (see xlsx.ts). Excel never changes that part, but inserting,
// deleting or sorting rows and columns there moves the cells it describes. Two things find them:
//
// - A hidden name for each sheet (_ChemIllustrator_Grid) lists the columns and rows the part
//   points at, as whole columns and rows (B:B, 5:5). Excel moves a name's references when rows
//   and columns are put in or taken out, as it does a formula's (ECMA-376 Part 1, 18.2.5), and
//   leaves them when sorting, so the name says where each of those columns and rows is now.
// - Each cell is then looked for by what was saved in it: where it should be now, under its
//   picture (a structure's, which Excel moves with its cell), or after a sort by the same value
//   in its column (a structure's SMILES, a property column's numbers).

import { Sheet, Filter, Condition, makeStructure, type Cell, type CellStyle, type Structure } from '../sheet/workbook';
import { cellName, colName, colOf, keyOf, quoteSheet, rowOf, splitAreas, MAX_COLS, MAX_ROWS, type Range } from '../sheet/refs';
import { formulaRefs, isWholeRows, mapRefs, isRelativeRef, nameRefAt, shiftFormula, nameParts, tokenize, type RefToken } from '../sheet/formula';
import type { CellRef } from '../sheet/refs';
import { boundNameTokens } from '../sheet/array-formulas';
import { mapChartRefs } from '../sheet/chart';
import { mapDashboardRefs } from '../sheet/dashboard';
import { isCard } from '../sheet/compound';
import { structurePrint } from '../sheet/structure-doc';
import { minOf } from './min-max';
import { xml } from './ooxml';
import type { ModelCell, ModelSheet, Wrote } from './xlsx';

/** The hidden name, one for each sheet (scoped to it), listing the columns and rows its part points at. */
export const GRID_NAME = '_ChemIllustrator_Grid';

/**
 * The columns and rows a sheet's part points at, in the order the hidden name lists them (columns
 * first). `cross`: those of the rows that only other sheets' formulas point at (not the part's own), or only
 * a chemistry formula's single cells and the formula's own row, which are never used to guess where rows before them
 * went (they say nothing of the rows above them: a row Excel took out between them and a structure above).
 */
export interface Grid { cols: number[]; rows: number[]; cross?: number[] }

/** A name's formula Excel takes at most this long (Excel's specifications and limits). */
const MAX_NAME_FORMULA = 8000;

/** Of how many further ranges of a sheet's rules what they read is listed. */
const MOST_RANGES = 200;

const onSheet = (r: RefToken, sheet: string) => !r.sheet || r.sheet.toLowerCase() === sheet.toLowerCase();

/**
 * The places just inside a block's two ends (none for a single place or one next to the other end): listed
 * too, so when Excel takes out an end of the block, where the rest of it is now is known and the
 * block shrinks to it, as Excel shrinks it.
 */
function innerOf(a: number, b: number | undefined): number[] {
  if (b === undefined) return [];
  const lo = Math.min(a, b), hi = Math.max(a, b);
  return hi - lo >= 2 ? [lo + 1, hi - 1] : [];
}

/**
 * The columns and rows other sheets' formulas point at on one sheet (crossRefs), and the places just inside their
 * blocks' ends (`innerCols`, `innerRows`: listed after the ends, in the room left, as a sheet's own are).
 */
export interface CrossRefs {
  cols: Set<number>;
  rows: Set<number>;
  innerCols?: Set<number>;
  innerRows?: Set<number>;
  /**
   * The same for what charts and dashboards read, on this sheet or another (listed last, in the room left: Excel's own
   * chart parts say where a chart's cells went too, but not a chemistry formula's).
   */
  shown?: { cols: Set<number>; rows: Set<number>; innerCols: Set<number>; innerRows: Set<number> };
}

/**
 * The columns and rows each sheet's part has formulas pointing at on another sheet, by that
 * sheet's name in lower case: every row, as Excel moves a reference to another sheet whether it is
 * fixed or not (coordinators #771). Each formula is read once; one without a sheet name in it
 * points at none.
 */
export function crossRefs(parts: { ms: ModelSheet; name: string }[]): Map<string, CrossRefs> {
  const out = new Map<string, CrossRefs>();
  for (const { ms, name } of parts) {
    for (const formula of partFormulas(ms)) {
      if (!formula.includes('!')) continue;
      for (const r of formulaRefs(formula)) {
        if (!r.sheet || r.broken || onSheet(r, name)) continue;
        const key = r.sheet.toLowerCase();
        let got = out.get(key);
        if (!got) out.set(key, (got = { cols: new Set(), rows: new Set(), innerCols: new Set(), innerRows: new Set() }));
        for (const c of [r.a, r.b]) {
          if (!c) continue;
          if (!isWholeRows(r)) got.cols.add(c.col);
          if (r.kind !== 'cols') got.rows.add(c.row);
        }
        if (!isWholeRows(r)) for (const i of innerOf(r.a.col, r.b?.col)) got.innerCols!.add(i);
        if (r.kind !== 'cols') for (const i of innerOf(r.a.row, r.b?.row)) got.innerRows!.add(i);
      }
    }
    for (const formula of shownFormulas(ms)) {
      for (const r of formulaRefs(formula)) {
        if (r.broken) continue;
        const key = (r.sheet ?? name).toLowerCase();
        let got = out.get(key);
        if (!got) out.set(key, (got = { cols: new Set(), rows: new Set() }));
        const at = (got.shown ??= { cols: new Set(), rows: new Set(), innerCols: new Set(), innerRows: new Set() });
        for (const c of [r.a, r.b]) {
          if (!c) continue;
          if (!isWholeRows(r)) at.cols.add(c.col);
          if (r.kind !== 'cols') at.rows.add(c.row);
        }
        if (!isWholeRows(r)) for (const i of innerOf(r.a.col, r.b?.col)) at.innerCols.add(i);
        if (r.kind !== 'cols') for (const i of innerOf(r.a.row, r.b?.row)) at.innerRows.add(i);
      }
    }
  }
  return out;
}

/** The references a sheet's part keeps in its charts and its dashboard's tiles, each as a formula. */
function shownFormulas(ms: ModelSheet): string[] {
  const out: string[] = [];
  const note = (f: string) => { out.push(f); return f; };
  for (const c of ms.charts ?? []) mapChartRefs(c, note);
  if (ms.dashboard) mapDashboardRefs(ms.dashboard, note);
  return out;
}

/** How long one column's or row's area is in the hidden name's formula (Sheet!$B:$B, or Sheet!$5:$5, with its comma). */
const areaLength = (q: string, col: boolean, i: number) => q.length + 2 * (col ? colName(i) : String(i + 1)).length + 5;

/**
 * The columns and rows a sheet's part points at (null when it points at none), and those that
 * formulas of the parts of other sheets point at on it (`elsewhere`, crossRefs). The part's own
 * go first; the other sheets' take what room the name has left (a name's formula has a length
 * limit), so many of them never push out the part's own, such as the end of its filter.
 */
export function gridOf(ms: ModelSheet, sheet: string, elsewhere?: CrossRefs): Grid | null {
  const cols = new Set<number>(), rows = new Set<number>();
  // the relative ends of blocks (listed after the rest, in the room left: a block is moved only through them, moveFormula)
  const rel = new Set<number>();
  // the places just inside blocks' ends (listed last of these, in the room left: they only let a block whose end Excel
  // took out shrink, so they never push out the ends themselves; for a block with a relative end as well, moveFormula)
  const innerCols = new Set<number>(), innerRows = new Set<number>();
  // a chemistry formula's single cells with a relative row, each with the formula's own row (listed last, both or neither,
  // in the room left: moved as the grid lists them while the formula's own row is listed where it was found, moveFormula's
  // `cells` and restoreSheet's `placed`)
  const single: [number, number][] = [];
  // a chemistry formula's block's relative ends, each with the formula's own row in the same way (after the single cells'
  // pairs, so these never push them out): so a cell found elsewhere is told from one left in place (restoreSheet's `went`)
  const blocks: [number, number][] = [];
  const refsOf = (formula: string, cellRow?: number) => {
    for (const r of formulaRefs(formula)) {
      if (!onSheet(r, sheet) || r.broken) continue;
      if (r.b && r.kind !== 'cols') for (const c of [r.a, r.b]) if (!c.absRow) rel.add(c.row);
      if (cellRow !== undefined && !r.b && r.kind !== 'cols' && !r.a.absRow) single.push([cellRow, r.a.row]);
      if (cellRow !== undefined && r.b && r.kind !== 'cols') for (const c of [r.a, r.b]) if (!c.absRow) blocks.push([cellRow, c.row]);
      for (const c of [r.a, r.b]) {
        if (!c) continue;
        if (!isWholeRows(r)) cols.add(c.col);
        if (c.absRow && r.kind !== 'cols') rows.add(c.row);
      }
      if (!isWholeRows(r)) for (const i of innerOf(r.a.col, r.b?.col)) innerCols.add(i);
      if (r.kind !== 'cols' && r.b) for (const i of innerOf(r.a.row, r.b.row)) innerRows.add(i);
    }
  };
  for (const { col, def } of ms.defs) {
    cols.add(col);
    rows.add(def.firstRow);
    if (def.firstRow > 0) rows.add(def.firstRow - 1);
    refsOf(def.formula);
  }
  for (const m of ms.cells) {
    cols.add(m.c);
    if (m.formula) refsOf(m.formula, m.r);
  }
  for (const c of ms.chemCols) cols.add(c);
  // (rules left out of Excel's copy for their chemistry: their ends, so they move with their cells;
  // whole columns and whole rows stay whole)
  const ends = (r: { r1: number; c1: number; r2: number; c2: number }) => {
    if (!(r.r1 === 0 && r.r2 >= MAX_ROWS - 1)) { rows.add(r.r1); rows.add(r.r2); }
    if (!(r.c1 === 0 && r.c2 >= MAX_COLS - 1)) { cols.add(r.c1); cols.add(r.c2); }
  };
  // (what the formulas read from each further range of a rule, whose places are not those they say for the first cell:
  // its columns, and the rows of its blocks; listed in the room left, for the first MOST_RANGES ranges of the sheet's rules)
  const farCols = new Set<number>(), farRows = new Set<number>();
  let rangesLeft = MOST_RANGES;
  const farther = (ranges: Range[], home: { row: number; col: number }, formulas: string[]) => {
    for (const r of ranges) {
      if (r.r1 === home.row && r.c1 === home.col) continue;
      if (!formulas.length || rangesLeft-- <= 0) return;
      for (const f of formulas) for (const x of formulaRefs(shiftFormula(f, r.r1 - home.row, r.c1 - home.col))) {
        if (!onSheet(x, sheet) || x.broken) continue;
        for (const c of [x.a, x.b]) if (c) { if (!isWholeRows(x)) farCols.add(c.col); if (x.b && x.kind !== 'cols' && !c.absRow) farRows.add(c.row); }
      }
    }
  };
  const out = new Set(ms.cfLeftOut ?? []);
  for (const cf of ms.condFormats ?? []) {
    if (!out.has(cf.id)) continue;
    cf.ranges.forEach(ends);
    if (cf.rule.kind === 'formula') farther(cf.ranges, { row: minOf(cf.ranges.map((r) => r.r1)), col: minOf(cf.ranges.map((r) => r.c1)) }, [cf.rule.formula.startsWith('=') ? cf.rule.formula : '=' + cf.rule.formula]);
    if (cf.rule.kind === 'formula') refsOf(cf.rule.formula.startsWith('=') ? cf.rule.formula : '=' + cf.rule.formula);
  }
  for (const v of ms.validationsLeftOut ?? []) {
    v.ranges.forEach(ends);
    if (v.ranges.length > 1) farther(v.ranges, { row: v.ranges[0].r1, col: v.ranges[0].c1 }, [v.value1, v.value2].flatMap((t) => (t && (t.trim().startsWith('=') || v.kind === 'custom') ? ['=' + t.trim().replace(/^=/, '')] : [])));
    for (const t of [v.value1, v.value2]) if (t && (t.trim().startsWith('=') || v.kind === 'custom')) refsOf('=' + t.trim().replace(/^=/, ''));
  }
  // (the cells a dashboard's stand-in charts read, so its own charts are still known when Excel moved their numbers)
  if (Array.isArray(ms.tileCharts)) for (const c of ms.tileCharts) for (const x of c.series) for (const f of [x.x, x.y, x.size]) if (f) refsOf(f);
  if (ms.filter) {
    // (its first and last rows, so rows put in or taken out inside it in Excel move its end too)
    rows.add(ms.filter.range.r1);
    rows.add(ms.filter.range.r2);
    cols.add(ms.filter.range.c1);
    cols.add(ms.filter.range.c2);
    for (const c of Object.keys(ms.filter.conditions)) cols.add(Number(c));
  }
  const grid = { cols: [...cols].sort((a, b) => a - b), rows: [...rows].sort((a, b) => a - b) };
  // within what a name's formula can hold: rows go first, then columns, from the far end
  const q = quoteSheet(sheet);
  let len = grid.cols.reduce((n, c) => n + areaLength(q, true, c), 0) + grid.rows.reduce((n, r) => n + areaLength(q, false, r), 0);
  while (len > MAX_NAME_FORMULA && (grid.rows.length || grid.cols.length)) {
    if (grid.rows.length) len -= areaLength(q, false, grid.rows.pop()!);
    else len -= areaLength(q, true, grid.cols.pop()!);
  }
  // then the other sheets' in the room left: columns, then rows, the last one first and then from the
  // top. Those left out are then each between two listed (or before the first), and a formula pointing
  // at one is only moved when the listed ones on each side of it moved alike (crossMap), as nothing
  // else says where it went
  const cross: number[] = [];
  const more = (have: number[], from: Iterable<number>, col: boolean, mark: boolean) => {
    const had = new Set(have);
    const all = [...new Set(from)].filter((i) => !had.has(i)).sort((a, b) => a - b);
    if (mark && all.length > 1) all.unshift(all.pop()!);
    for (const i of all) {
      const n = areaLength(q, col, i);
      if (len + n > MAX_NAME_FORMULA) break;
      len += n;
      have.push(i);
      if (mark && !col) cross.push(i);
    }
    have.sort((a, b) => a - b);
  };
  if (elsewhere) {
    more(grid.cols, elsewhere.cols, true, true);
    more(grid.rows, elsewhere.rows, false, true);
  }
  // then the relative ends of blocks, the places just inside blocks' ends, then the columns and rows Formula Style was set off on (columns first), in the room
  // left, so many of them never push out the places that formulas and the filter point at, here or on other sheets
  more(grid.rows, rel, false, false);
  more(grid.cols, innerCols, true, false);
  more(grid.rows, innerRows, false, false);
  // (and what a rule's further ranges read)
  more(grid.cols, farCols, true, false);
  more(grid.rows, farRows, false, false);
  // (and those inside other sheets' blocks, after this sheet's own)
  if (elsewhere?.innerCols) more(grid.cols, elsewhere.innerCols, true, true);
  if (elsewhere?.innerRows) more(grid.rows, elsewhere.innerRows, false, true);
  more(grid.cols, ms.chemOffCols ?? [], true, false);
  more(grid.rows, ms.chemOffRows ?? [], false, false);
  // (the single cells' pairs, from the top: a pair that doesn't fit ends them, as `more` does; then the blocks' in the same way)
  const have = new Set(grid.rows);
  for (const pairs of [single, blocks]) {
    for (const pair of pairs.sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
      const add = [...new Set(pair)].filter((i) => !have.has(i));
      const n = add.reduce((t, i) => t + areaLength(q, false, i), 0);
      if (len + n > MAX_NAME_FORMULA) break;
      len += n;
      for (const i of add) { have.add(i); grid.rows.push(i); cross.push(i); }
    }
  }
  grid.rows.sort((a, b) => a - b);
  // (and last what charts and dashboards read)
  const shown = elsewhere?.shown;
  if (shown) {
    more(grid.cols, shown.cols, true, true);
    more(grid.rows, shown.rows, false, true);
    more(grid.cols, shown.innerCols, true, true);
    more(grid.rows, shown.innerRows, false, true);
  }
  // (the blocks Advanced Filter copied to, and the ends of the runs of rows one hid)
  more(grid.cols, (ms.extracts ?? []).flatMap((x) => [x.c1, x.c2]), true, false);
  more(grid.rows, (ms.extracts ?? []).flatMap((x) => [x.r1, x.r2]), false, false);
  more(grid.rows, (ms.leftOut ?? []).flat(), false, false);
  if (!grid.cols.length && !grid.rows.length) return null;
  return cross.length ? { ...grid, cross: cross.sort((a, b) => a - b) } : grid;
}

/**
 * The formulas a sheet's part holds (its property columns', its chemistry formulas', and those of the rules left
 * out of Excel's copy for their chemistry), which may point at other sheets.
 */
export function partFormulas(ms: ModelSheet): string[] {
  const out = [...ms.defs.map((d) => d.def.formula), ...ms.cells.flatMap((m) => (m.formula ? [m.formula] : []))];
  const left = new Set(ms.cfLeftOut ?? []);
  for (const cf of ms.condFormats ?? []) if (left.has(cf.id) && cf.rule.kind === 'formula') out.push(cf.rule.formula.startsWith('=') ? cf.rule.formula : '=' + cf.rule.formula);
  for (const v of ms.validationsLeftOut ?? []) for (const t of [v.value1, v.value2]) if (t && (t.trim().startsWith('=') || v.kind === 'custom')) out.push('=' + t.trim().replace(/^=/, ''));
  return out;
}

/** The hidden name holding a sheet's grid, for the workbook's definedNames (`si` is the sheet's place in the list). */
export function gridNameXml(grid: Grid, sheet: string, si: number): string {
  const q = quoteSheet(sheet);
  const areas = [...grid.cols.map((c) => `${q}!$${colName(c)}:$${colName(c)}`), ...grid.rows.map((r) => `${q}!$${r + 1}:$${r + 1}`)];
  return `<definedName name="${GRID_NAME}" localSheetId="${si}" hidden="1">${xml(areas.join(','))}</definedName>`;
}

/** Where a sheet's columns and rows are now: null for one Excel took out. */
export interface Mover {
  row(r: number): number | null;
  col(c: number): number | null;
  /** Where other sheets' columns and rows are now, by sheet name (for formulas that point at them); undefined or STILL where they stayed. */
  sheets?: (name: string) => Mover | undefined;
  /**
   * For another sheet's formulas pointing here: where a row (column) is now, without guessing one
   * the grid does not list from a single neighbour (crossMap); null when that is not known.
   */
  crossRow?(r: number): number | null;
  crossCol?(c: number): number | null;
  /** Whether Excel took this row (column) out, as the grid's name says (not just: not known). */
  rowGone?(r: number): boolean;
  colGone?(c: number): boolean;
  /**
   * Where a row (column) is now, only if the grid's name lists it: a number, null for one taken out,
   * undefined for one it doesn't list (nothing is guessed for it, as row and col do).
   */
  rowListed?(r: number): number | null | undefined;
  colListed?(c: number): number | null | undefined;
}

export const STILL: Mover = { row: (r) => r, col: (c) => c };

/** The place of the first of these pairs, in the order of their first numbers, that is past `i` (a sheet's rows can be asked about one by one). */
function after(pairs: readonly (readonly [number, unknown])[], i: number): number {
  let lo = 0, hi = pairs.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[mid][0] <= i) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * A map from where some rows (or columns) were to where they are now, guessing the rest from the
 * nearest one before them. `cross`: listed rows only other sheets point at, which a row before every
 * other listed one is not guessed from (they can be far below the sheet's own cells).
 */
function axisMap(pairs: Map<number, number | null>, max: number, cross?: Set<number>): (i: number) => number | null {
  const known = [...pairs].filter((p): p is [number, number] => p[1] !== null).sort((a, b) => a[0] - b[0]);
  const first = known.find((p) => !cross?.has(p[0]));
  return (i) => {
    if (pairs.has(i)) return pairs.get(i)!;
    // before the first one, the way the first of the sheet's own moved (most often rows put in above a table)
    const near = known[after(known, i) - 1] ?? first;
    const to = near ? i + near[1] - near[0] : i;
    return to < 0 || to >= max ? null : to;
  };
}

/**
 * Where a row (or column) another sheet's formula points at is now: the listed ones as the name
 * says; one not listed (the name had no room for it, gridOf) only when the listed ones on each side
 * of it moved by the same amount, else null (not known: the formula is not moved but left as Excel's
 * value, as for a cell taken out).
 */
function crossMap(pairs: Map<number, number | null>, max: number): (i: number) => number | null {
  const listed = [...pairs].sort((a, b) => a[0] - b[0]);
  return (i) => {
    if (pairs.has(i)) return pairs.get(i)!;
    const next = after(listed, i), lo = listed[next - 1], hi = listed[next];
    if (!lo || !hi || lo[1] === null || hi[1] === null || lo[1] - lo[0] !== hi[1] - hi[0]) return null;
    const to = i + lo[1] - lo[0];
    return to < 0 || to >= max ? null : to;
  };
}

/**
 * Where the grid's columns and rows are now, from the hidden name's formula as the file has it
 * (B:B, 5:5, or #REF! for one taken out). STILL when the name doesn't list as many as the grid.
 */
export function readGridName(text: string | null | undefined, grid: Grid | undefined): Mover {
  if (!text || !grid) return STILL;
  const whole = splitAreas(text);
  const areas = whole.map((a) => a.slice(a.lastIndexOf('!') + 1).trim());
  if (areas.length !== grid.cols.length + grid.rows.length) return STILL;
  const cols = new Map<number, number | null>(), rows = new Map<number, number | null>();
  let moved = false;
  areas.forEach((a, i) => {
    const isCol = i < grid.cols.length;
    const was = isCol ? grid.cols[i] : grid.rows[i - grid.cols.length];
    const m = isCol ? /^\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})$/.exec(a) : /^\$?(\d{1,7}):\$?(\d{1,7})$/.exec(a);
    let now: number | null = null;
    if (m && m[1].toUpperCase() === m[2].toUpperCase()) {
      now = isCol ? colNumber(m[1]) : Number(m[1]) - 1;
      // (a row 0, or one past the last, is no place)
      if (now < 0 || now >= (isCol ? MAX_COLS : MAX_ROWS)) { moved = true; return; }
    }
    // (only #REF! says Excel took the column or row out: an area that can't be read otherwise says nothing of where
    // it went, and is left out, as one the name doesn't list)
    // (its area only, after the sheet's name, which may itself hold #REF! inside its quotes; or a bare #REF!)
    else if (!/^#REF!$/i.test(whole[i].trim()) && !/#REF!/i.test(whole[i].trim().replace(/^(?:'(?:[^']|'')*'|[^'!]*)!/, ''))) { moved = true; return; }
    (isCol ? cols : rows).set(was, now);
    if (now !== was) moved = true;
  });
  if (!moved) return STILL;
  const cross = Array.isArray(grid.cross) ? new Set(grid.cross) : undefined;
  return { row: axisMap(rows, MAX_ROWS, cross), col: axisMap(cols, MAX_COLS), crossRow: crossMap(rows, MAX_ROWS), crossCol: crossMap(cols, MAX_COLS), rowGone: (i) => rows.get(i) === null, colGone: (i) => cols.get(i) === null, rowListed: (i) => rows.get(i), colListed: (i) => cols.get(i) };
}

function colNumber(name: string): number {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/**
 * A formula of this sheet that was in one cell and is now in another, its references moved as
 * Excel moved the cells: rows relative to the cell go with it, columns and fixed rows go where
 * the grid says. References to another sheet go where that sheet's grid says (`m.sheets`), as
 * Excel moves them when it puts in or takes out rows or columns there (coordinators #771). Null
 * when a cell it points at was taken out.
 */
export function moveFormula(text: string, sheet: string, from: { row: number; col: number }, to: { row: number; col: number }, m: Mover, refErrors = true,
  /**
   * A chemistry formula in a cell (not a property column's or a rule's, whose relative rows are each cell's own row): a
   * single cell of this sheet with a relative row (=MW(A5)) goes where the grid's name lists its row, as Excel moves
   * it, not with the formula's own cell (rows taken out between the two move only one of them); with the cell when
   * the name doesn't list it.
   * 'own': a property column's or a rule's formula, written for the first of its cells (=SUM(B2:C2) in row 2): a block's
   * relative rows are each cell's own row too, and go with that first cell, whatever rows were put in or taken out.
   */
  cells: boolean | 'own' = false,
  /**
   * How a chemistry formula's cell came to be elsewhere than the grid says (restoreSheet), for its references with a
   * relative row, single cells and blocks alike: `with` (a sort, or cells put in that moved what it reads as well): the rows
   * go with the formula's own cell; `stay` (cut and pasted, dragged, or cells put in above it alone): the rows are where the
   * grid's name lists them, as Excel keeps the references of a cell that is cut; `unknown`: the formula is not kept (Excel's
   * value is). Unset: as the grid lists them.
   */
  went?: Went): string | null {
  if (m === STILL && from.row === to.row && from.col === to.col) return text;
  let lost = false;
  const out = mapRefs(text, (r) => {
    if (r.broken) return r;
    const here = onSheet(r, sheet);
    // (a cell of another sheet: where that sheet's grid says it is now, fixed or not, as the formula's own cell moving doesn't move it)
    const o = here ? m : m.sheets?.(r.sheet!);
    if (!o || (!here && o === STILL)) return r;
    const whole = r.kind === 'cols';
    // A block on this sheet with a relative end (one end or both) is not moved with the formula's own cell: rows put in
    // or taken out between the two cells would make it too long or too short, and the formula's cell staying put says
    // nothing of rows taken out above its end. Its end is where the grid's name lists its row, else not known
    // (the formula keeps Excel's value). Movers that list nothing (the grid still, or made by hand) move it with the cell.
    const relBlock = cells !== 'own' && here && !whole && !!r.b && (!r.a.absRow || !r.b.absRow);
    const relative = relBlock || (cells !== 'own' && here && !whole && !r.b && !r.a.absRow);
    // ('gone': the formula's own row was taken out, so how it came to where it is can't be told: cut and pasted, its rows are as the grid lists them; sorted, they went with it)
    if (relative && (went === 'unknown' || went === 'gone')) { lost = true; return r; }
    const stays = relative && went === 'stay';
    const listedEnds = (stays || (relBlock && went !== 'with')) && !!o.rowListed;
    // where one row (or column) of the reference is now: a number; GONE when Excel took it out; null when that is not known
    // (`listed`: only as the grid's name lists it, nothing guessed, for the places looked through to find what is left of a block)
    const rowNow = (c: CellRef, i: number, listed = false): number | null => {
      if (whole) return i;
      if (cells === true && here && !r.b && !c.absRow && o.rowListed) {
        const v = o.rowListed(i);
        if (v === null) return o.rowGone?.(i) ? GONE : null;
        if (v !== undefined) return v >= 0 && v < MAX_ROWS ? v : null;
      }
      if (listedEnds && !c.absRow) listed = true;
      else if (here && !c.absRow && !stays) { const v = i + to.row - from.row; return v >= 0 && v < MAX_ROWS ? v : null; }
      let v: number | null | undefined;
      if (listed) v = o.rowListed ? o.rowListed(i) : o.rowGone?.(i) ? null : undefined;
      else v = (here ? o.row : o.crossRow ?? o.row)(i);
      if (v === undefined) return null;
      return v !== null ? (v >= 0 && v < MAX_ROWS ? v : null) : o.rowGone?.(i) ? GONE : null;
    };
    const colNow = (_c: CellRef, i: number, listed = false): number | null => {
      let v: number | null | undefined;
      if (listed) v = o.colListed ? o.colListed(i) : o.colGone?.(i) ? null : undefined;
      else v = (here ? o.col : o.crossCol ?? o.col)(i);
      if (v === undefined) return null;
      return v !== null ? (v >= 0 && v < MAX_COLS ? v : null) : o.colGone?.(i) ? GONE : null;
    };
    const a = r.a, b = r.b;
    const rows = shrunk(a.row, b?.row, (i, end, listed) => rowNow(end === 'b' && b ? b : a, i, listed));
    const cols: ReturnType<typeof shrunk> = isWholeRows(r) ? [a.col, b!.col] : shrunk(a.col, b?.col, (i, end, listed) => colNow(end === 'b' && b ? b : a, i, listed));
    if (rows === null || cols === null) { lost = true; return r; }
    // (a cell taken out is #REF!, as in Excel; so is a block of which none is left)
    // (not for a property column's formula, which is not kept with a #REF! in it: its column is Excel's values then)
    if (rows === GONE || cols === GONE) { if (!refErrors) lost = true; return refErrors ? { ...r, broken: true } : r; }
    return { ...r, a: { ...a, row: rows[0], col: cols[0] }, ...(b ? { b: { ...b, row: rows[1], col: cols[1] } } : {}) };
  });
  return lost ? null : out;
}

/** How a formula's cell came to be elsewhere than the grid says, for its references with a relative row (moveFormula's `went`). */
export type Went = 'with' | 'stay' | 'unknown' | 'gone';

/** A row or column Excel took out (its place in a reference is #REF!, or shrinks a block). */
const GONE = -1;

/**
 * The places of a reference's one or two ends along one axis, as the moves say: those of a block
 * taken out at its ends come in to the nearest place left, as Excel shrinks a block (and as adjustRef
 * does); GONE when none of it is left, null when a place is not known (or the block is typed backwards).
 */
function shrunk(a: number, b: number | undefined, at: (i: number, end: 'a' | 'b', listed?: boolean) => number | null): [number, number] | typeof GONE | null {
  const va = at(a, 'a');
  if (b === undefined) return va === null ? null : va === GONE ? GONE : [va, va];
  let vb = at(b, 'b');
  if (va === null || vb === null) return null;
  let lo = va;
  if (va === GONE || vb === GONE) {
    if (a > b) return null;
    // The ends left are found through the places the grid's name lists only: a place it doesn't list
    // might be taken out or still there, and is not guessed (null: the formula keeps Excel's value).
    // The walk stops at the first place not taken out, so it is as long as the run of listed ones.
    if (va === GONE) {
      let i = a + 1;
      // bounded: each step passes a place the grid lists as taken out, and ends at the other end of the block
      while (i <= b && at(i, 'a', true) === GONE) i++;
      if (i > b) return GONE;
      const v = at(i, 'a', true);
      if (v === null || v === GONE) return null;
      lo = v;
    }
    if (vb === GONE) {
      let i = b - 1;
      // bounded: each step passes a place the grid lists as taken out, and ends at the other end of the block
      while (i >= a && at(i, 'b', true) === GONE) i--;
      if (i < a) return GONE;
      const v = at(i, 'b', true);
      if (v === null || v === GONE) return null;
      vb = v;
    }
  }
  return [lo, vb];
}

/** A filter with its range and columns moved as the grid says (null when its columns were taken out). */
export function moveFilter(f: Filter, m: Mover): Filter | null {
  const r1 = m.row(f.range.r1), c1 = m.col(f.range.c1), c2 = m.col(f.range.c2), r2 = m.row(f.range.r2);
  // (its last row taken out in Excel: Excel's own range for it stands)
  if (r1 === null || c1 === null || c2 === null || r2 === null) return null;
  const conditions: Record<number, Condition> = {};
  for (const [c, cond] of Object.entries(f.conditions)) {
    const to = m.col(Number(c));
    if (to !== null) conditions[to] = cond;
  }
  // (its keys in a range's own order, r1, c1, r2, c2, so the next save writes the same part)
  return { range: { r1, c1, r2: Math.max(r1, r2), c2 }, conditions };
}

/** A value as a key for finding cells holding it (numbers to 12 significant figures, as files round them). */
const valueKey = (v: Wrote): string => (typeof v === 'number' ? 'n' + Number(v.toPrecision(12)) : typeof v + ':' + String(v));

/**
 * A value a spill cell was saved with, as a number (FNV-1a of its key; 0 for an empty cell): an
 * array of more than 100,000 cells notes these rather than the values themselves, to keep the
 * file small, so a value typed over one of them in Excel is still told from those saved.
 */
export function spillHash(v: Wrote): number {
  if (v === null || v === '') return 0;
  const t = valueKey(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193);
  return (h >>> 0) || 1;
}

/** The most cells of a formula's references, and of its row, their numbers are made from (more: none is made). */
const MAX_READ_CELLS = 1000;
const MAX_ROW_CELLS = 64;

/** Whether a reference reads cells of this sheet by a row relative to the formula's own. */
const relativeHere = (r: RefToken, sheet: string): boolean => r.kind !== 'cols' && onSheet(r, sheet) && (!r.a.absRow || (!!r.b && !r.b.absRow));

/**
 * What the cells of this sheet a formula reads by a relative row hold, as one number: the same formula with its
 * references moved to where those cells went gives the same (`hashAt`: a cell's value as spillHash gives it). Null for none, a reference that is broken, or too many cells.
 */
export function readsKey(formula: string, sheet: string, hashAt: (r: number, c: number) => number): number | null {
  let h = 0, n = 0;
  for (const r of formulaRefs(formula)) {
    if (!relativeHere(r, sheet)) continue;
    if (r.broken) return null;
    const b = r.b ?? r.a, r1 = Math.min(r.a.row, b.row), r2 = Math.max(r.a.row, b.row), c1 = Math.min(r.a.col, b.col), c2 = Math.max(r.a.col, b.col);
    n += (r2 - r1 + 1) * (c2 - c1 + 1);
    if (n > MAX_READ_CELLS) return null;
    for (let y = r1; y <= r2; y++) for (let x = c1; x <= c2; x++) h = (Math.imul(h, 0x01000193) ^ hashAt(y, x)) >>> 0;
  }
  return n ? h : null;
}

/** What the first cells of a row hold besides the one in column `but` (`cells`: the row's cells in column order), as one number: 0 when there is nothing else. */
export function rowKey(cells: readonly number[], but: number, at: (k: number) => Wrote): number {
  let h = 0, n = 0;
  for (const k of cells) {
    if (colOf(k) === but) continue;
    const v = spillHash(at(k));
    if (!v) continue;
    h = (Math.imul(h, 0x01000193) ^ v) >>> 0;
    if (++n >= MAX_ROW_CELLS) break;
  }
  return n ? h || 1 : 0;
}

/** The most cells looked at for a formula typed over in Excel. */
const MOST_TRIED = 1000;

/** What each row of a file's sheet holds besides one column's cell (rowKey), its cells gone through once, when first asked. */
function rowsNow(raw: Map<number, Wrote>): (r: number, but: number) => number {
  let rows: Map<number, number[]> | null = null;
  return (r, but) => {
    if (!rows) {
      rows = new Map();
      for (const k of raw.keys()) { const l = rows.get(rowOf(k)); if (l) l.push(k); else rows.set(rowOf(k), [k]); }
      for (const l of rows.values()) l.sort((a, b) => a - b);
    }
    return rowKey(rows.get(r) ?? [], but, (k) => raw.get(k) ?? null);
  };
}

/** Spill hashes as text for the file (base64 of their bytes, little-endian). */
export function spillHashText(hashes: Uint32Array): string {
  const bytes = new Uint8Array(hashes.length * 4);
  const dv = new DataView(bytes.buffer);
  hashes.forEach((h, i) => dv.setUint32(i * 4, h, true));
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * How many times each of the `wanted` spill hashes is in their text, read a part at a time (null when
 * it can't be read, or doesn't hold exactly `most` hashes: a damaged or made-up list is not decoded,
 * and only the hashes of the cells that may be cleared are counted, so it can't fill memory).
 */
function spillHashCounts(text: string, most: number, wanted: Set<number>): Map<number, number> | null {
  if (!(most >= 0) || text.length > 4 * Math.ceil((4 * most) / 3)) return null;
  const out = new Map<number, number>();
  // (a list cut short, with fewer hashes than the block has cells or a part of one at the end, is
  // damaged too: the cells whose hashes are missing would be left in the array's way)
  let bytes = 0;
  // (16 characters of base64 are 12 bytes, three whole hashes)
  const CHUNK = 16 * 0x8000;
  for (let at = 0; at < text.length; at += CHUNK) {
    let bin: string;
    try { bin = atob(text.slice(at, at + CHUNK)); } catch { return null; }
    bytes += bin.length;
    for (let i = 0; i + 3 < bin.length; i += 4) {
      const h = (bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0;
      if (h && wanted.has(h)) out.set(h, (out.get(h) ?? 0) + 1);
    }
  }
  return bytes === 4 * most ? out : null;
}

/** The most saved cells of a formula's blocks looked at to tell whether they moved with it (more: not known). */
const MAX_BLOCK_CELLS = 1000;

/**
 * How each chemistry formula's cell got where it was found (`at`, by the cell's place in the part) from where the grid says
 * its row is, told by the other cells saved: a sort puts the rows of a column in another order, so the places its cells
 * left are the places others of them came to, round to the first (`with`). Then what the cells it reads held when saved
 * (`reads`, readsKey; files saved before have none): found as far from where they were as the formula, and not still in
 * their places, `with`; still in their places alone, `stay`, when its row is where it was too (a sort takes a row of what
 * it reads elsewhere with it) and the place it left is empty. Else only what is sure is said, as a wrong guess
 * is a wrong number nobody is told of (plain numbers are not among the cells saved, so they say nothing of a sort):
 * - `stay` (cut and pasted, dragged, or cells put in): the place it left is empty now, and either another cell saved in its
 *   row is still there with something else in the row the formula came to (a sort moves whole rows), or every cell it reads
 *   by a relative row is a saved one still in its place;
 * - `with`: what it reads by a relative row, at both ends of its blocks, moved as far as the formula did;
 * - `unknown` for the rest: the cell keeps the value Excel shows, and that is said on opening.
 * Each column is gone through once, at the first formula asked for.
 */
function wentFinder(ms: ModelSheet, sheet: string, m: Mover, at: Map<number, { r: number; c: number }>, raw: Map<number, Wrote>, same: (a: Wrote, b: Wrote) => boolean, rowNow: (r: number, but: number) => number): (x: ModelSheet['cells'][number], own: number, p: { r: number; c: number }) => Went {
  /** The moves of a sort, as row was > row now (a cell of the formula's row that a sort of its column moved says it too). */
  let sorted: Set<string> | null = null;
  /** The saved cells by column as saved, in order of their rows: the row, where the grid says it is, and where the cell is (null: not found). */
  const byCol = new Map<number, [number, number, number | null][]>();
  /** The saved cells still where the grid says they are, by row as saved. */
  const inPlace = new Map<number, { c: number; wrote: Wrote }[]>();
  const read = () => {
    sorted = new Set();
    /** By column now: from where the grid says a cell is to where it was found. */
    const moves = new Map<number, Map<number, number>>();
    ms.cells.forEach((x, i) => {
      const r = m.row(x.r), c = m.col(x.c), p = at.get(i);
      if (r === null || c === null) return;
      const list = byCol.get(x.c);
      const e: [number, number, number | null] = [x.r, r, p && p.c === c ? p.r : null];
      if (list) list.push(e); else byCol.set(x.c, [e]);
      if (p && p.c === c && p.r === r && x.wrote !== null && x.wrote !== '') {
        const row = inPlace.get(x.r);
        if (row) row.push({ c, wrote: x.wrote }); else inPlace.set(x.r, [{ c, wrote: x.wrote }]);
      }
      if (!p || p.c !== c || p.r === r) return;
      const mv = moves.get(c);
      if (mv) mv.set(r, p.r); else moves.set(c, new Map([[r, p.r]]));
    });
    for (const list of byCol.values()) list.sort((a, b) => a[0] - b[0]);
    for (const mv of moves.values()) {
      const seen = new Set<number>();
      for (const first of mv.keys()) {
        // bounded: each step passes a row not seen before
        const path: number[] = [];
        let r = first;
        while (mv.has(r) && !seen.has(r)) { seen.add(r); path.push(r); r = mv.get(r)!; }
        if (path.length && r === first) for (const f of path) sorted.add(`${f}>${mv.get(f)}`);
      }
    }
  };
  return (x, own, p) => {
    if (!sorted) read();
    if (sorted!.has(`${own}>${p.r}`)) return 'with';
    const left = raw.get(keyOf(own, p.c)) ?? null;
    const cut = left === null || left === '';
    if (typeof x.reads === 'number') {
      const found = (went: Went): boolean => {
        const f = moveFormula(x.formula!, sheet, { row: x.r, col: x.c }, { row: p.r, col: p.c }, m, true, false, went);
        return f !== null && readsKey(f, sheet, (r, c) => spillHash(raw.get(keyOf(r, c)) ?? null)) === x.reads;
      };
      const there = found('stay'), along = found('with');
      if (along && !there) return 'with';
      if (there && !along && cut && (x.row === 0 || (rowNow(own, p.c) === x.row && rowNow(p.r, p.c) !== x.row))) return 'stay';
    }
    if (cut && (inPlace.get(x.r) ?? []).some((y) => !same(raw.get(keyOf(p.r, y.c)) ?? null, y.wrote))) return 'stay';
    // whether everything read by a relative row is known to be in its place (moved with the formula)
    let stay = cut, moved = true, looked = 0;
    for (const r of formulaRefs(x.formula!)) {
      if (r.broken || !relativeHere(r, sheet)) continue;
      const b = r.b ?? r.a;
      const r1 = Math.min(r.a.row, b.row), r2 = Math.max(r.a.row, b.row), c1 = Math.min(r.a.col, b.col), c2 = Math.max(r.a.col, b.col);
      let still = 0, top = false, bottom = false;
      for (const [c, list] of byCol) {
        if (c < c1 || c > c2) continue;
        let lo = 0, hi = list.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid][0] < r1) lo = mid + 1; else hi = mid; }
        for (; lo < list.length && list[lo][0] <= r2; lo++) {
          if (++looked > MAX_BLOCK_CELLS) return 'unknown';
          const [row, was, now] = list[lo];
          if (now === was) { still++; moved = false; continue; }
          stay = false;
          if (now === null || now - was !== p.r - own) moved = false;
          if (row === r1) top = true;
          if (row === r2) bottom = true;
        }
      }
      if (still < (r2 - r1 + 1) * (c2 - c1 + 1)) stay = false;
      if (!top || !bottom) moved = false;
      if (!stay && !moved) return 'unknown';
    }
    return stay ? 'stay' : moved ? 'with' : 'unknown';
  };
}

/** The most cells noted for a workbook (heldCells): past it none are, and a cell cut away from a formula is not told. */
const MAX_HELD = 100_000;

/** A sheet as written, for heldCells: its cells' keys and what each holds in the file. */
export interface WrittenSheet { ms: ModelSheet; name: string; keys: Iterable<number>; at: (k: number) => Wrote }

/** A defined name as the formulas see it: its formula, and the sheet it belongs to (none: the workbook). */
export interface BookName { name: string; formula: string; on?: string }

/** A block of cells on a sheet (its name in lower case). */
interface Block extends Range { on: string; /** Read through a defined name. */ named?: boolean }

/**
 * The blocks a formula reads other than by references of its own to a cell or a block: whole columns (A:A), and all that the
 * defined names in it stand for, and the names in those. `of` gives a formula's, as the cell at (row, col) of `sheet` reads it.
 */
function wideReader(names: readonly BookName[], sheets: ReadonlySet<string>): (formula: string, sheet: string, row: number, col: number) => Block[] {
  const by = new Map<string, BookName>();
  // (a sheet's own name wins over the workbook's on that sheet, and the first of two alike)
  const keyFor = (on: string | undefined, name: string) => `${(on ?? '').toLowerCase()}!${name.toLowerCase()}`;
  for (const n of names) { const k = keyFor(n.on, n.name); if (!by.has(k)) by.set(k, n); }
  /** What a formula holds: its references, and the words that can be names. Read once for each formula. */
  const held = new Map<string, { refs: RefToken[]; words: string[] }>();
  const partsOf = (text: string) => {
    let got = held.get(text);
    if (!got) {
      got = { refs: [], words: [] };
      try {
        const toks = tokenize(text.startsWith('=') ? text.slice(1) : text);
        // (a name LET or LAMBDA gives is its own there, whatever the workbook's of the same name stands for)
        const bound = by.size && toks.some((t) => t.t === 'name' || t.t === 'fn') ? boundNameTokens(toks) : null;
        toks.forEach((t, i) => {
          if (t.t === 'ref') got!.refs.push(t.v);
          else if (by.size && (t.t === 'name' || t.t === 'fn') && !bound?.has(i)) got!.words.push(t.v);
        });
      } catch { /* a formula that can't be read reads nothing */ }
      held.set(text, got);
    }
    return got;
  };
  /** What the names of a formula stand for, where none of it goes by the formula's place: made once for all the formulas that use the same names. */
  const whole = new Map<string, Block[]>();
  return (formula, sheet, row, col) => {
    const own = partsOf(formula);
    const like = own.words.length ? `${sheet} ${JSON.stringify([own.words, own.refs.filter((x) => x.kind === 'cols')])}` : '', had = whole.get(like);
    if (had) return had;
    let anywhere = true;
    const out: Block[] = [];
    const add = (r: RefToken, home: string, named?: boolean) => {
      if (r.broken) return;
      const b = r.b ?? r.a;
      out.push({ on: (r.sheet ?? home).toLowerCase(), r1: Math.min(r.a.row, b.row), r2: Math.max(r.a.row, b.row), c1: Math.min(r.a.col, b.col), c2: Math.max(r.a.col, b.col), ...(named ? { named } : {}) });
    };
    for (const x of own.refs) if (x.kind === 'cols') add(x, sheet);
    // (each name once, however many of the others use it, as the sheet it is read on finds it: Workbook.nameFor)
    const met = new Set<string>(), todo = own.words.map((word) => ({ word, home: sheet }));
    for (let next = todo.pop(); next !== undefined; next = todo.pop()) {
      const { sheet: on, name } = nameParts(next.word);
      // (Data!Amounts: that sheet's own, or the workbook's where it has none; nothing where there is no such sheet)
      if (on !== undefined && !sheets.has(on.toLowerCase())) continue;
      const n = on !== undefined ? by.get(keyFor(on, name)) ?? by.get(keyFor(undefined, name)) : by.get(keyFor(next.home, name)) ?? by.get(keyFor(undefined, name));
      if (!n) continue;
      // (a sheet's own name reads its own sheet's cells and names, wherever it is used)
      const home = n.on ?? next.home, key = `${keyFor(n.on, n.name)} ${home.toLowerCase()}`;
      if (met.has(key)) continue;
      met.add(key);
      const is = partsOf(n.formula);
      for (const x of is.refs) {
        if (isRelativeRef(x)) anywhere = false;
        add(nameRefAt(x, row, col), home, true);
      }
      for (const word of is.words) todo.push({ word, home });
    }
    if (like && anywhere) whole.set(like, out);
    return out;
  };
}

/**
 * Notes on each sheet's part what the cells chemistry formulas read hold (spillHash), and how many cells of the workbook
 * hold the same (ModelSheet.held): Excel is given those formulas as values, so when it moves a cell one of them reads (cut
 * and pasted) nothing in the file says so but these (cutAway). `names`: the workbook's defined names, which formulas read cells by too.
 */
export function heldCells(sheets: WrittenSheet[], names: readonly BookName[] = [], /** The names of all the workbook's sheets. */ all: readonly string[] = sheets.map((x) => x.name)): void {
  for (const s of sheets) besideFormulas(s);
  /** By sheet and column, the rows read, as blocks. */
  const read: ReadRows = new Map();
  let wide = 0;
  // (a block that many formulas read is noted once, so it takes its columns' room once)
  const noted = new Set<string>();
  for (const { ms, name } of sheets) for (const x of ms.cells) {
    if (!x.formula) continue;
    for (const r of formulaRefs(x.formula)) {
      if (r.broken || (r.kind !== 'cell' && r.kind !== 'range')) continue;
      const b = r.b ?? r.a, r1 = Math.min(r.a.row, b.row), r2 = Math.max(r.a.row, b.row), c1 = Math.min(r.a.col, b.col), c2 = Math.max(r.a.col, b.col);
      const on = (r.sheet ?? name).toLowerCase(), key = blockKey({ on, r1, r2, c1, c2 });
      if (noted.has(key)) continue;
      noted.add(key);
      if ((wide += c2 - c1 + 1) > 10 * MAX_HELD) return;
      noteRows(read, on, r1, r2, c1, c2);
    }
  }
  // whole columns, and what names stand for: each noted as well while all of it is within the limit, the smallest first
  const of = wideReader(names, new Set(all.map((n) => n.toLowerCase()))), blocks = new Map<string, Block>(), seen = new Set<Block[]>();
  for (const { ms, name } of sheets) for (const x of ms.cells) {
    if (!x.formula) continue;
    const reads = of(x.formula, name, x.r, x.c);
    // (kept as saved: Excel moves a name's cells with it, and nothing in the file says from where)
    if (reads.length <= MOST_BLOCKS && reads.some((b) => b.named)) x.wide = reads.map((b) => [b.on, b.r1, b.c1, b.r2, b.c2]);
    if (seen.has(reads)) continue;
    seen.add(reads);
    for (const b of reads) blocks.set(blockKey(b), b);
  }
  let held = heldIn(sheets, read);
  if (!held) return;
  if (blocks.size) {
    const cells = new Map(sheets.map((s) => { const on = s.name.toLowerCase(); return [on, cellsByCol(s.keys, s.at, [...blocks.values()].filter((b) => b.on === on))]; }));
    // (a cell in several blocks counts once: those read already are marked, and stepped over)
    const met = new Map<Filled, Int32Array>();
    const spans = (on: string, b: Range) => {
      const out: [Filled, number, number][] = [], cols = cells.get(on);
      const add = (l: Filled | undefined) => { if (l) out.push([l, firstFrom(l, b.r1), firstFrom(l, b.r2 + 1)]); };
      // (the block's columns or those with cells, whichever are fewer)
      if (cols && b.c2 - b.c1 < cols.size) for (let c = b.c1; c <= b.c2; c++) add(cols.get(c)); // bounded: fewer than the filled columns
      else for (const [c, l] of cols ?? []) if (c >= b.c1 && c <= b.c2) add(l);
      return out;
    };
    const mark = (l: Filled, lo: number, hi: number) => {
      let next = met.get(l);
      if (!next) { next = new Int32Array(l.length + 1); for (let k = 0; k < next.length; k++) next[k] = k; met.set(l, next); }
      for (let k = unmet(next, lo); k < hi; k = unmet(next, k)) next[k] = k + 1;
    };
    for (const [on, cols] of read) for (const [c, l] of cells.get(on) ?? []) for (const [r1, r2] of cols.get(c) ?? []) mark(l, firstFrom(l, r1), firstFrom(l, r2 + 1));
    let n = [...held.values()].reduce((t, l) => t + l.length, 0), steps = 10 * MAX_HELD;
    const sized = [...blocks.values()].filter((b) => (wide += b.c2 - b.c1 + 1) <= 10 * MAX_HELD).map((b) => { const at = spans(b.on, b); return { b, at, n: at.reduce((t, [, lo, hi]) => t + hi - lo, 0) }; }).sort((a, b) => a.n - b.n);
    for (const { b, at } of sized) {
      let more = 0;
      for (const [l, lo, hi] of at) {
        const next = met.get(l);
        if (!next) more += hi - lo; else for (let k = unmet(next, lo); k < hi && n + more <= MAX_HELD && steps > 0; k = unmet(next, k + 1)) { more++; steps--; }
      }
      if (steps <= 0) break;
      // (one that doesn't fit: a later one may, all but a few of its cells read already)
      if (n + more > MAX_HELD) continue;
      n += more;
      for (const [l, lo, hi] of at) mark(l, lo, hi);
      noteRows(read, b.on, b.r1, b.r2, b.c1, b.c2);
    }
    held = heldIn(sheets, read) ?? held;
  }
  const counts = countOf(new Set([...held.values()].flatMap((l) => l.map((x) => x[1]))), sheets.map((s) => ({ keys: s.keys, at: s.at })));
  for (const [s, list] of held) if (list.length) s.ms.held = list.sort((a, b) => a[0] - b[0]).map(([k, h]) => [rowOf(k), colOf(k), h, counts.get(h) ?? 1]);
}

/** The most cells beside a sheet's chemistry formulas, in their columns, whose values are noted (ModelSheet.beside). */
const MAX_BESIDE = 20_000;
/** Notes on a sheet's part what the other cells of its chemistry formulas' columns hold (ModelSheet.beside). */
function besideFormulas({ ms, keys, at }: WrittenSheet): void {
  const cols = new Map<number, [number[], number[]]>();
  for (const x of ms.cells) if (x.formula && !cols.has(x.c)) cols.set(x.c, [[], []]);
  if (!cols.size) return;
  const own = new Set(ms.cells.map((x) => keyOf(x.r, x.c)));
  let left = MAX_BESIDE;
  for (const k of keys) {
    const list = cols.get(colOf(k));
    if (!list || own.has(k)) continue;
    const v = at(k);
    if (v === null || v === '') continue;
    // (a column with too many is left out whole)
    if (left-- <= 0) { cols.delete(colOf(k)); continue; }
    list[0].push(rowOf(k)); list[1].push(spillHash(v));
  }
  if (cols.size) ms.beside = [...cols].map(([c, [rows, values]]) => [c, rows, values]);
}

/** The most blocks read by a formula with a name in it that are kept with it. */
const MOST_BLOCKS = 50;

/** A column's cells that hold something: their rows, in order, and what each holds (spillHash). */
type Filled = { r: number; h: number }[];
/** The cells of a sheet that hold something, by column. */
type ByCol = Map<number, Filled>;

/** The place in a column's list of the first cell at `row` or below. */
function firstFrom(l: Filled, row: number): number {
  let lo = 0, hi = l.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid].r < row) lo = mid + 1; else hi = mid; }
  return lo;
}

/** The first place from `k` on that is not marked: `next` leads from a marked one toward it (its own number for one that isn't), by shorter ways once gone. */
function unmet(next: Int32Array, k: number): number {
  let to = k;
  while (next[to] !== to) to = next[to];
  while (next[k] !== to && next[k] !== k) { const on = next[k]; next[k] = to; k = on; }
  return to;
}

/** `blocks`: only the columns these read. */
function cellsByCol(keys: Iterable<number>, at: (k: number) => Wrote, blocks: Iterable<Range>): ByCol {
  const out: ByCol = new Map();
  const wanted = new Set<number>();
  // (each column once, however many wide blocks there are)
  let next = 0;
  for (const b of [...blocks].sort((a, z) => a.c1 - z.c1)) for (next = Math.max(next, b.c1); next <= Math.min(b.c2, MAX_COLS - 1); next++) wanted.add(next);
  if (wanted.size) for (const k of keys) {
    const c = colOf(k), h = wanted.has(c) ? spillHash(at(k)) : 0;
    if (!h) continue;
    const l = out.get(c);
    if (l) l.push({ r: rowOf(k), h }); else out.set(c, [{ r: rowOf(k), h }]);
  }
  for (const l of out.values()) l.sort((a, b) => a.r - b.r);
  return out;
}

/** Calls `each` with what each filled cell of a block holds; how many there are. */
function cellsIn(cells: ByCol | undefined, b: Range, each: (h: number, r: number, c: number) => void): number {
  let n = 0;
  if (cells) for (const [c, l] of cells) {
    if (c < b.c1 || c > b.c2) continue;
    for (let lo = firstFrom(l, b.r1); lo < l.length && l[lo].r <= b.r2; lo++) { each(l[lo].h, l[lo].r, c); n++; }
  }
  return n;
}

const blockKey = (b: Block): string => `${b.r1} ${b.c1} ${b.r2} ${b.c2} ${b.on}`;

/** By sheet (its name in lower case) and column, the rows that formulas read, as blocks. */
type ReadRows = Map<string, Map<number, [number, number][]>>;

function noteRows(read: ReadRows, on: string, r1: number, r2: number, c1: number, c2: number): void {
  let cols = read.get(on);
  if (!cols) read.set(on, (cols = new Map()));
  for (let c = c1; c <= c2; c++) { const l = cols.get(c); if (l) l.push([r1, r2]); else cols.set(c, [[r1, r2]]); }
}

/** The cells in the rows read, with what each holds, by sheet; null when they are more than MAX_HELD. */
function heldIn(sheets: WrittenSheet[], read: ReadRows): Map<WrittenSheet, [number, number][]> | null {
  const held = new Map<WrittenSheet, [number, number][]>();
  let n = 0;
  for (const s of sheets) {
    const cols = read.get(s.name.toLowerCase());
    if (!cols) continue;
    for (const l of cols.values()) {
      // (blocks that meet as one, so a cell is looked for once in each column's list)
      l.sort((a, b) => a[0] - b[0]);
      let to = 0;
      for (const b of l) { if (b[0] <= l[to][1] + 1) l[to][1] = Math.max(l[to][1], b[1]); else l[++to] = [b[0], b[1]]; }
      l.length = to + 1;
    }
    const list: [number, number][] = [];
    for (const k of s.keys) {
      const l = cols.get(colOf(k)), r = rowOf(k);
      if (!l) continue;
      let lo = 0, hi = l.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid][1] < r) lo = mid + 1; else hi = mid; }
      if (lo === l.length || l[lo][0] > r) continue;
      const h = spillHash(s.at(k));
      if (!h) continue;
      if (++n > MAX_HELD) return null;
      list.push([k, h]);
    }
    held.set(s, list);
  }
  return held;
}

/** How many cells hold each of these hashes. */
function countOf(wanted: Set<number>, sheets: { keys: Iterable<number>; at: (k: number) => Wrote }[]): Map<number, number> {
  const out = new Map<number, number>();
  if (wanted.size) for (const s of sheets) for (const k of s.keys) { const h = spillHash(s.at(k)); if (h && wanted.has(h)) out.set(h, (out.get(h) ?? 0) + 1); }
  return out;
}

/** A chemistry formula put back by restoreSheet: as saved, as it is now, and what its cell (and those its array took) held before. */
export interface PutBack { x: ModelSheet['cells'][number]; r: number; c: number; formula: string; was: Cell | undefined; cleared: [number, Cell][] }

/** The most places looked through to tell whether values are still in the blocks formulas read (cutAway). */
const MAX_PLACES = 5_000_000;

/** The most blocks compared for the whole columns and names of a workbook's formulas (cutAway). */
const MAX_PAIRS = 500_000;
/** The blocks a formula reads, each as saved and as it is now. */
type Pairs = { was: Block; is: Block }[];

/**
 * Chemistry formulas that read a cell which was cut and pasted elsewhere in Excel: their cells keep the value Excel shows
 * (those formulas are given back), as the formula would read the empty place the cell left. A cell was cut, not cleared, when its
 * place is empty and as many cells of the workbook hold its value as when it was saved. Not looked for in a block that
 * rows or columns were put into or taken out of, where a cell's place is not known. Of what whole columns and the workbook's
 * defined names (`names`, as they are now) read, all that was in it when saved is compared with all that is in it now.
 */
export function cutAway(sheets: { s: Sheet; ms: ModelSheet; m: Mover; raw: Map<number, Wrote>; put: PutBack[] }[], raws: Map<number, Wrote>[], names: readonly BookName[] = [], /** The names of all the workbook's sheets. */ all: readonly string[] = sheets.map((x) => x.s.name)): { s: Sheet; f: PutBack }[] {
  const empty = (v: Wrote | undefined) => v === undefined || v === null || v === '';
  /** The cells whose place is empty now, by sheet (its name now) and column as saved, rows in order. */
  const left = new Map<string, Map<number, { row: number; h: number; n: number }[]>>();
  const gone = new Map<number, number>();
  for (const { s, ms, m, raw } of sheets) {
    if (!Array.isArray(ms.held)) continue;
    const cols = new Map<number, { row: number; h: number; n: number }[]>();
    for (const [row, col, h, n] of ms.held) {
      const r = m.row(row), c = m.col(col);
      if (r === null || c === null || !empty(raw.get(keyOf(r, c)))) continue;
      const l = cols.get(col), e = { row, h, n };
      if (l) l.push(e); else cols.set(col, [e]);
      gone.set(h, (gone.get(h) ?? 0) + 1);
    }
    if (cols.size) left.set(s.name.toLowerCase(), cols);
  }
  const of = wideReader(names, new Set(all.map((n) => n.toLowerCase())));
  /** What each formula reads by whole columns and names, as saved and as it is now. */
  const wide = new Map<PutBack, Pairs>();
  /** The formulas whose blocks are past MAX_PAIRS: whether one was cut out of them is not known. */
  const past = new Set<PutBack>();
  // (formulas with the same names share their blocks, and the pairs made of them)
  const pairsOf = new Map<Block[], Map<Block[], Pairs>>();
  let pairs = 0;
  // (the blocks saved for one name are written with each formula that reads it: one list of them for all)
  const savedBlocks = new Map<string, Block[]>();
  // (a sheet Excel gave another name goes by its name now throughout, as the formulas put back do)
  const nameNow = new Map(sheets.map(({ s, ms }) => [ms.name.toLowerCase(), s.name.toLowerCase()]));
  for (const { s, put } of sheets) for (const f of put) {
    const is = of(f.formula, s.name, f.r, f.c);
    if (!is.length) continue;
    let saved: Block[];
    if (Array.isArray(f.x.wide)) {
      const key = JSON.stringify(f.x.wide), had = savedBlocks.get(key);
      saved = had ?? f.x.wide.filter((b) => Array.isArray(b) && typeof b[0] === 'string').map(([on, r1, c1, r2, c2]): Block => ({ on: nameNow.get(on.toLowerCase()) ?? on, r1, c1, r2, c2 }));
      if (!had) savedBlocks.set(key, saved);
    } else saved = of(f.x.formula!, s.name, f.x.r, f.x.c);
    if (saved.length !== is.length) continue;
    let made = pairsOf.get(saved)?.get(is);
    if (!made) {
      if ((pairs += is.length) > MAX_PAIRS) { past.add(f); continue; }
      made = is.map((b, i) => ({ was: saved[i], is: b }));
      const by = pairsOf.get(saved);
      if (by) by.set(is, made); else pairsOf.set(saved, new Map([[is, made]]));
    }
    wide.set(f, made);
  }
  if (!gone.size && !wide.size && !past.size) return [];
  const now = countOf(new Set(gone.keys()), raws.map((raw) => ({ keys: raw.keys(), at: (k) => raw.get(k) ?? null })));
  for (const cols of left.values()) for (const [c, l] of cols) {
    const cut = l.filter((e) => (now.get(e.h) ?? 0) > e.n - gone.get(e.h)!).sort((a, b) => a.row - b.row);
    if (cut.length) cols.set(c, cut); else cols.delete(c);
  }
  // (a sheet whose cells were only cleared has none that was cut)
  for (const [on, cols] of left) if (!cols.size) left.delete(on);
  // (by sheet and value, where the values that left their cells are now, and where all of the saved cells holding them were)
  type Place = { r: number; c: number };
  type Places = Map<string, Map<number, Place[]>>;
  const note = (into: Places, sheet: string, h: number, at: Place) => {
    let of = into.get(sheet);
    if (!of) into.set(sheet, (of = new Map()));
    const l = of.get(h);
    if (l) l.push(at); else of.set(h, [at]);
  };
  const wasAt: Places = new Map(), nowAt: Places = new Map();
  for (const { s, ms, raw } of sheets) {
    const key = s.name.toLowerCase();
    if (Array.isArray(ms.held)) for (const [row, col, h] of ms.held) if (gone.has(h)) note(wasAt, key, h, { r: row, c: col });
    for (const [k, v] of raw) { const h = spillHash(v); if (h && gone.has(h)) note(nowAt, key, h, { r: rowOf(k), c: colOf(k) }); }
  }
  /** How many places a value has that pass `test`, each `key` counted once (−1 once too many were looked through: not known). */
  let looks = MAX_PLACES;
  const counted = new Map<string, number>();
  const count = (key: string, l: Place[] | undefined, test: (p: Place) => boolean): number => {
    const had = counted.get(key);
    if (had !== undefined) return had;
    const n = (looks -= l?.length ?? 0) < 0 ? -1 : (l ?? []).filter(test).length;
    counted.set(key, n);
    return n;
  };
  /** Whether as many cells of a block (as saved, and now) hold a value as did. */
  const stillIn = (h: number, was: string, now: string, a: Range, b: Range): boolean => {
    const inside = (R: Range) => (p: Place) => p.r >= R.r1 && p.r <= R.r2 && p.c >= R.c1 && p.c <= R.c2;
    const key = (t: string, sheet: string, R: Range) => `${t} ${h} ${R.r1} ${R.c1} ${R.r2} ${R.c2} ${sheet}`;
    const before = count(key('was', was, a), wasAt.get(was)?.get(h), inside(a)), after = count(key('now', now, b), nowAt.get(now)?.get(h), inside(b));
    return before >= 0 && after >= before;
  };
  /**
   * By sheet (its name when saved), the cells noted then, each where it was, and which of those places are empty or hold something else now;
   * by sheet (its name now), the filled cells now; and how many cells of the workbook hold each value noted, then and now.
   */
  const heldBy = new Map<string, ByCol>(), moved = new Map<string, Map<number, 'empty' | 'other'>>(), nowBy = new Map<string, ByCol>(), heldN = new Map<number, number>();
  let nowN = new Map<number, number>();
  if (wide.size) {
    const blocks = new Map<string, Block>();
    for (const l of new Set(wide.values())) for (const { is } of l) blocks.set(blockKey(is), is);
    for (const { s, ms, m, raw } of sheets) {
      const cols: ByCol = new Map(), places = new Map<number, 'empty' | 'other'>(), on = s.name.toLowerCase();
      if (Array.isArray(ms.held)) for (const [r, c, h, n] of ms.held) {
        heldN.set(h, n);
        const l = cols.get(c), row = m.row(r), col = m.col(c), v = row === null || col === null ? undefined : raw.get(keyOf(row, col));
        if (l) l.push({ r, h }); else cols.set(c, [{ r, h }]);
        if (row !== null && col !== null && spillHash(v ?? null) !== h) places.set(keyOf(r, c), empty(v) ? 'empty' : 'other');
      }
      for (const l of cols.values()) l.sort((a, b) => a.r - b.r);
      heldBy.set(on, cols);
      moved.set(on, places);
      nowBy.set(on, cellsByCol(raw.keys(), (k) => raw.get(k) ?? null, [...blocks.values()].filter((b) => b.on === on)));
    }
    nowN = countOf(new Set(heldN.keys()), raws.map((raw) => ({ keys: raw.keys(), at: (k) => raw.get(k) ?? null })));
  }
  const cutFrom = new Map<string, boolean>();
  let wideLooks = MAX_PLACES;
  /**
   * Whether a cell was cut out of a block: fewer of its cells hold a value than did, though as many of the workbook do; the value is not
   * where it was (as it is where a name was given other cells); and its place is empty, or, where rows put in elsewhere leave its place not
   * known, fewer of the block's cells are filled while they go down as far as they did (they don't where a row was taken out).
   */
  const lost = ({ was, is }: { was: Block; is: Block }): boolean => {
    const key = `${blockKey(was)} ${blockKey(is)}`, had = cutFrom.get(key);
    if (had !== undefined) return had;
    // (once too many were looked through it is not known, and the value Excel shows is kept where any cell was cut away)
    let out = left.size > 0;
    if (wideLooks >= 0) {
      const less = new Map<number, number>(), there = heldBy.get(was.on), places = moved.get(was.on);
      let lastWas = -1, lastIs = -1;
      const before = cellsIn(there, was, (h, r) => { less.set(h, (less.get(h) ?? 0) + 1); lastWas = Math.max(lastWas, r); });
      const after = cellsIn(nowBy.get(is.on), is, (h, r) => { const n = less.get(h); if (n) less.set(h, n - 1); lastIs = Math.max(lastIs, r); });
      wideLooks -= 2 * before + after;
      const fewer = after < before && lastIs >= lastWas;
      out = false;
      cellsIn(there, was, (h, r, c) => {
        // (more of the block's cells lost the value than the workbook did: one of two that held it may be cleared, the other cut)
        if (out || (less.get(h) ?? 0) <= Math.max(0, (heldN.get(h) ?? 1) - (nowN.get(h) ?? 0))) return;
        const at = places?.get(keyOf(r, c));
        out = at === 'empty' || (at === 'other' && fewer);
      });
    }
    cutFrom.set(key, out);
    return out;
  };
  const lostFrom = new Map<Pairs, boolean>();
  const anyLost = (l: Pairs | undefined): boolean => {
    if (!l) return false;
    let out = lostFrom.get(l);
    if (out === undefined) lostFrom.set(l, (out = l.some(lost)));
    return out;
  };
  const rawOf = new Map(sheets.map((x) => [x.s.name.toLowerCase(), x.raw]));
  const dropped: { s: Sheet; f: PutBack }[] = [];
  for (const { s, put } of sheets) for (const f of put) {
    const was = formulaRefs(f.x.formula!), is = formulaRefs(f.formula);
    if (was.length !== is.length) continue;
    const reads = (past.has(f) ? left.size > 0 : anyLost(wide.get(f))) || was.some((r, i) => {
      const cols = left.get((r.sheet ?? s.name).toLowerCase()), t = is[i];
      if (!cols?.size || r.broken || t.broken || (r.kind !== 'cell' && r.kind !== 'range')) return false;
      const b = r.b ?? r.a, tb = t.b ?? t.a, r1 = Math.min(r.a.row, b.row), r2 = Math.max(r.a.row, b.row), c1 = Math.min(r.a.col, b.col), c2 = Math.max(r.a.col, b.col);
      const to1 = Math.min(t.a.row, tb.row), at1 = Math.min(t.a.col, tb.col);
      if (Math.abs(t.a.row - tb.row) !== r2 - r1 || Math.abs(t.a.col - tb.col) !== c2 - c1) return false;
      const there = rawOf.get((t.sheet ?? s.name).toLowerCase());
      for (const [c, l] of cols) {
        if (c < c1 || c > c2) continue;
        let lo = 0, hi = l.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (l[mid].row < r1) lo = mid + 1; else hi = mid; }
        for (; lo < l.length && l[lo].row <= r2; lo++) {
          // (a formula that moved with its row reads another place, where the value may be)
          const row = l[lo].row - r1 + to1, h = l[lo].h;
          if (!empty(there?.get(keyOf(row, c - c1 + at1)))) continue;
          // (a value that only went to another cell of the same block, as in a sort of rows with an empty cell in it, is still read)
          const wasOn = (r.sheet ?? s.name).toLowerCase(), nowOn = (t.sheet ?? s.name).toLowerCase();
          if (r.b && stillIn(h, wasOn, nowOn, { r1, c1, r2, c2 }, { r1: to1, c1: at1, r2: to1 + r2 - r1, c2: at1 + c2 - c1 })) continue;
          // (a fixed cell that is empty now: whether a sort or a cut and paste of its row emptied it can't be told, so
          // the value Excel shows is kept, and that is said, rather than another number shown without a word)
          return true;
        }
      }
      return false;
    });
    if (!reads) continue;
    s.setCell(f.r, f.c, f.was);
    for (const [k, cell] of f.cleared) s.setCell(rowOf(k), colOf(k), cell);
    dropped.push({ s, f });
  }
  return dropped;
}

/** What restoring a sheet's part did. */
export interface Restored {
  structures: number;
  /** The chemistry formulas put back (cutAway looks through them once every sheet is read). */
  put: PutBack[];
  /** Structures, calculated cells and chemistry formulas changed (or taken out) in Excel: they show what Excel saved. */
  changed: number;
  /** The cells of those now, where that is known. */
  changedAt: number[];
  /** The cells of structures that could be any of several with the same SMILES, which they show instead. */
  unsure: number[];
}

/**
 * Put a sheet's part back on the cells Excel saved: each piece only where its cell still holds
 * what was saved, wherever Excel moved that cell. `raw` is each cell's value as the file has it;
 * `pictures` the cell each structure's picture is over now, by the cell it was saved over.
 */
export function restoreSheet(
  s: Sheet, ms: ModelSheet, raw: Map<number, Wrote>, m: Mover, pictures: Map<string, { r: number; c: number }>,
  same: (a: Wrote, b: Wrote) => boolean, hidden: string,
  inArray: (r: number, c: number) => boolean = () => false,
  /** The workbook's saved structures by the SMILES each was saved as, for cells copied in Excel (restoreCopies). */
  copies?: ReadonlyMap<string, ModelCell | null>,
  /** The saved structure whose picture is over a cell now, where it was saved as the text there. */
  drawn: Drawn = () => undefined,
): Restored {
  const out: Restored = { structures: 0, changed: 0, changedAt: [], unsure: [], put: [] };
  for (const col of ms.chemCols) {
    const c = m.col(col);
    if (c !== null) s.patchColumn(c, { chem: true });
  }
  // (Formula Style set off on a column or row on purpose)
  for (const col of ms.chemOffCols ?? []) {
    const c = m.col(col);
    if (c !== null) s.patchColumn(c, { chem: false });
  }
  // (a row's own formatting, and only the cells that are there in it, from an index of the sheet's cells by row made once:
  // not a visit to every column of every row)
  const offRows = new Set<number>();
  for (const row of ms.chemOffRows ?? []) { const r = m.row(row); if (r !== null) offRows.add(r); }
  if (offRows.size) {
    const inRow = new Map<number, number[]>();
    for (const k of s.cells.keys()) {
      const r = rowOf(k);
      if (!offRows.has(r)) continue;
      const list = inRow.get(r);
      if (list) list.push(colOf(k)); else inRow.set(r, [colOf(k)]);
    }
    const off = { chem: false };
    for (const r of offRows) {
      const whole = { r1: r, c1: 0, r2: r, c2: MAX_COLS - 1 };
      s.patchLineStyles(whole, () => off);
      s.patchEmpty(whole, off);
      // (the empty cells where a formatted column crosses the row have the row's setting from patchLineStyles)
      const at = new Set(inRow.get(r) ?? []);
      for (const c of s.colDefs.keys()) at.add(c);
      for (const c of at) s.patchStyle({ r1: r, c1: c, r2: r, c2: c }, off);
    }
  }
  // cells with formatting of their own in a chemistry column are chemistry too
  const chemCols = new Set(ms.chemCols.map((col) => m.col(col)).filter((c): c is number => c !== null));
  if (chemCols.size) for (const [k, c] of [...s.cells]) if (c.style && c.style.chem === undefined && chemCols.has(colOf(k))) s.setCell(rowOf(k), colOf(k), { ...c, style: { ...c.style, chem: true } });
  // and cells with formatting of their own in a column set off are off (their own formatting would otherwise
  // shadow the column's setting, as Excel's file can't say it)
  const offCols = new Set((ms.chemOffCols ?? []).map((col) => m.col(col)).filter((c): c is number => c !== null));
  if (offCols.size) for (const [k, c] of [...s.cells]) if (c.style && c.style.chem === undefined && offCols.has(colOf(k))) s.setCell(rowOf(k), colOf(k), { ...c, style: { ...c.style, chem: false } });
  // property columns, with their formulas' references moved as Excel moved the cells
  for (const { col, def } of ms.defs) {
    // it starts under its header row, wherever that went (rows put in under the header are in the table)
    const head = def.firstRow > 0 ? m.row(def.firstRow - 1) : null;
    const c = m.col(col), first = head !== null ? head + 1 : m.row(def.firstRow);
    const formula = c === null || first === null ? null : moveFormula(def.formula, s.name, { row: def.firstRow, col }, { row: first, col: c }, m, false, 'own');
    if (c !== null && first !== null && formula !== null) s.setColDef(c, { ...def, firstRow: first, formula });
  }

  // where each cell is now: first where the grid says it is (or under its picture), then by its value
  const at = new Map<number, { r: number; c: number }>();
  const claimed = new Set<number>();
  // (a structure, property value or chemistry formula was saved as its value: a cell holding a
  // formula now was given one in Excel, and is that formula, even with the same value)
  const savedAsValue = (i: number) => !!(ms.cells[i].structure || ms.cells[i].computed || ms.cells[i].formula);
  // (nor is a cell an array formula made in Excel fills, though it holds no formula of its own: `inArray`)
  const byExcel = (r: number, c: number) => !!s.cell(r, c)?.input?.startsWith('=') || inArray(r, c);
  const holds = (i: number, r: number, c: number) => !claimed.has(keyOf(r, c)) && same(raw.get(keyOf(r, c)) ?? null, ms.cells[i].wrote)
    && !(savedAsValue(i) && byExcel(r, c));
  /** Whether a saved cell is a structure whose SMILES its format hid: text typed and shown is not it, wherever it went. */
  const onlyHidden = (i: number) => !!ms.cells[i].structure && !ms.cells[i].shown;
  const claim = (i: number, r: number, c: number) => { at.set(i, { r, c }); claimed.add(keyOf(r, c)); };
  // saved as a value, and its cell (where the grid says it is now) given a formula in Excel: that
  // formula took its place, and it is not looked for in other cells holding the same value
  const replaced = new Set<number>();
  ms.cells.forEach((x, i) => {
    const r = m.row(x.r), c = m.col(x.c);
    if (r !== null && c !== null && holds(i, r, c)) return claim(i, r, c);
    // (a structure's picture, which Excel moves with its cell, first: the cell guessed for it may be another's)
    const p = x.structure ? pictures.get(cellName(x.r, x.c)) : undefined;
    if (p && holds(i, p.r, p.c)) return claim(i, p.r, p.c);
    if (r !== null && c !== null && savedAsValue(i) && byExcel(r, c)) replaced.add(i);
  });
  const rowNow = rowsNow(raw);
  // a formula whose own cell holds another value now: typed over in Excel, unless that is the value another cell of
  // the column had and has no more, which a sort put there (not with the rest of its row still beside it). One typed over is only where the
  // rest of its row went as well, or where another saved cell was that isn't there now (a column on its own, sorted).
  // (where the file doesn't say what the column's other cells held, any value may have come by a sort)
  const wroteIn = new Map<number, Set<number>>();
  for (const [c0, rows, values] of ms.beside ?? []) {
    const c = m.col(c0), l = new Set<number>();
    rows.forEach((r0, k) => { const r = m.row(r0); if (r === null || c === null || spillHash(raw.get(keyOf(r, c)) ?? null) !== values[k]) l.add(values[k]); });
    wroteIn.set(c0, l);
  }
  ms.cells.forEach((x, i) => { if (!at.has(i) && x.wrote !== null && x.wrote !== '') wroteIn.get(x.c)?.add(spillHash(x.wrote)); });
  const typedOver = new Set<number>(), gone = new Set<number>();
  ms.cells.forEach((x, i) => {
    if (at.has(i)) return;
    const r = m.rowListed ? m.rowListed(x.r) : m.row(x.r), c = m.col(x.c);
    if (typeof r !== 'number' || c === null) return;
    gone.add(keyOf(r, c));
    if (!x.formula || replaced.has(i)) return;
    const here = raw.get(keyOf(r, c)) ?? null;
    if (here !== null && here !== '' && (wroteIn.get(x.c)?.has(spillHash(here)) === false || (!!x.row && rowNow(r, c) === x.row))) typedOver.add(i);
  });
  const couldBe = (i: number, r: number, c: number) => holds(i, r, c) && (!typedOver.has(i) || gone.has(keyOf(r, c)) || (!!ms.cells[i].row && rowNow(r, c) === ms.cells[i].row));
  const wanted = new Set(ms.cells.filter((x, i) => !at.has(i) && !replaced.has(i) && x.wrote !== null && x.wrote !== '').map((x) => valueKey(x.wrote)));
  if (wanted.size) {
    const byValue = new Map<string, number[]>();
    // the same by value and column, rows in order (a cell other than a structure's looks in its own column only)
    const byCol = new Map<string, number[]>();
    // the cells holding a value, by row, for a structure looking in other columns
    const sorted = new Map<string, number[]>();
    // (those in the format that hides a SMILES are listed on their own as well, under HIDE and the key: onlyHidden)
    const HIDE = 'hidden|';
    for (const [k, v] of raw) {
      if (v === null || v === '') continue;
      const key = valueKey(v);
      // (not a cell already claimed: each formula not found would look through them all, and hold none of them)
      if (!wanted.has(key) || claimed.has(k)) continue;
      for (const kk of s.cell(rowOf(k), colOf(k))?.style?.numFmt === hidden ? [key, HIDE + key] : [key]) {
        const list = byValue.get(kk);
        if (list) list.push(k); else byValue.set(kk, [k]);
        const ck = `${kk}|${colOf(k)}`;
        const rows = byCol.get(ck);
        if (rows) rows.push(rowOf(k)); else byCol.set(ck, [rowOf(k)]);
      }
    }
    for (const rows of byCol.values()) rows.sort((a, b) => a - b);
    // the nearest row holding it in a column, outward from where it was (the upper one of two as near); one found
    // is taken off the list, so a column of few values isn't searched again and again
    const nearestIn = (i: number, key: string, c0: number, r0: number): boolean => {
      const rows = byCol.get(`${key}|${c0}`);
      if (!rows) return false;
      let lo = 0, hi = rows.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid] < r0) lo = mid + 1; else hi = mid; }
      let L = lo - 1, R = lo, tried = 0;
      while (L >= 0 || R < rows.length) {
        const dl = L >= 0 ? r0 - rows[L] : Infinity, dr = R < rows.length ? rows[R] - r0 : Infinity;
        const left = dl <= dr;
        const j = left ? L : R;
        // (one taken since, from the other list it is in, or by a structure of another column)
        if (claimed.has(keyOf(rows[j], c0))) {
          rows.splice(j, 1);
          if (left) { L--; R--; }
          continue;
        }
        // (bounded: one typed over, with many cells holding its old value, is given up on)
        if (typedOver.has(i) && ++tried > MOST_TRIED) return false;
        if (couldBe(i, rows[j], c0)) { claim(i, rows[j], c0); rows.splice(j, 1); return true; }
        if (left) L--; else R++;
      }
      return false;
    };
    ms.cells.forEach((x, i) => {
      if (at.has(i) || replaced.has(i) || x.wrote === null || x.wrote === '') return;
      const r0 = m.row(x.r) ?? x.r, c0 = m.col(x.c);
      const key = (onlyHidden(i) ? HIDE : '') + valueKey(x.wrote);
      // (a cell other than a structure's looks in its own column only)
      if (c0 !== null && nearestIn(i, key, c0, r0)) return;
      if (!x.structure) return;
      // a structure's SMILES (hidden by its format, or saved shown where no picture could be made) may be in another column:
      // only looked for when its own column has none (every cell there that can hold it was already looked at)
      let best: number | null = null;
      // (the cells holding the value, by row, made once for it: the nearest eligible one is found outward from where
      // the structure was, and a cell another structure or a value in its column took is taken off the list as it is passed)
      let cand = sorted.get(key);
      if (!cand) {
        cand = (byValue.get(key) ?? []).filter((k) => !claimed.has(k)).sort((a, b) => rowOf(a) - rowOf(b) || colOf(a) - colOf(b));
        sorted.set(key, cand);
      }
      let lo = 0, hi = cand.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (rowOf(cand[mid]) < r0) lo = mid + 1; else hi = mid; }
      let L = lo - 1, R = lo;
      while (L >= 0 || R < cand.length) {
        const dl = L >= 0 ? r0 - rowOf(cand[L]) : Infinity, dr = R < cand.length ? rowOf(cand[R]) - r0 : Infinity;
        const left = dl <= dr;
        const ix = left ? L : R;
        const k = cand[ix];
        if (claimed.has(k)) {
          cand.splice(ix, 1);
          // (those after it moved up one: the next one on the right is at R still, and the right side moves down with the left)
          if (left) { L--; R--; }
          continue;
        }
        const r = rowOf(k), c = colOf(k);
        if (c !== c0 && holds(i, r, c)) { best = k; break; }
        if (left) L--; else R++;
      }
      if (best !== null) {
        claim(i, rowOf(best), colOf(best));
      }
    });
  }

  const wentOf = wentFinder(ms, s.name, m, at, raw, same, rowNow);

  // (by the row each was fitted on: another row of the same height may have been set by hand)
  const autoPx = new Map((ms.autoRows ?? []).map(([r, px]) => [r, px]));
  for (const [r, px] of ms.autoRows ?? []) {
    const to = m.row(r);
    if (to !== null && s.rowHeights.get(to) === px) s.setRowHeight(to, undefined);
  }
  const structureCols = new Set<number>();
  /** How many more rows and columns of saved array blocks are gone through to find where they end now: a made-up file's could each run to the foot of the sheet. */
  let ends = 1_000_000;
  /** The places the saved cells are in now, and where the row of each was and is (in order). */
  let taken: Set<number> | undefined, went: [number, number][] | undefined;
  /** Whether a row the file doesn't list went where the saved cells next to it, above and below, did: one put in over them is not listed itself. */
  const goesWith = (was: number, now: number): boolean => {
    went ??= [...at].map(([i, q]): [number, number] => [ms.cells[i].r, q.r]).sort((a, b) => a[0] - b[0]);
    const next = after(went, was);
    return [went[next - 1], went[next]].every((q) => !q || q[1] - q[0] === now - was);
  };
  ms.cells.forEach((x, i) => {
    const p = at.get(i);
    if (x.structure) { const c = p?.c ?? m.col(x.c); if (c !== null) structureCols.add(c); }
    if (!p) {
      if (!x.structure && !x.computed && !x.formula) return;
      // (its place now, unless its row or column was taken out)
      const r = m.row(x.r), c = m.col(x.c);
      out.changed++;
      // (not where another saved cell is now, which is as saved)
      if (r !== null && c !== null && r < MAX_ROWS && c < MAX_COLS && (typeof m.rowListed?.(x.r) === 'number' || goesWith(x.r, r)) && !(taken ??= new Set([...at.values()].map((q) => keyOf(q.r, q.c)))).has(keyOf(r, c))) out.changedAt.push(keyOf(r, c));
      return;
    }
    const isChanged = () => { out.changed++; out.changedAt.push(keyOf(p.r, p.c)); };
    const cur = s.cell(p.r, p.c);
    // Excel's formatting, with what it couldn't hold put back
    // (chem: false in an entry from an older build meant unset, not off: only chemOff, which this program writes for it, is off)
    const style = x.fix ? tidy({ ...cur?.style, ...x.fix, ...(x.fix.chemOff || 'chem' in x.fix ? { chem: x.fix.chemOff ? false : x.fix.chem ? true : undefined } : {}), chemOff: undefined } as Record<string, unknown>) : cur?.style;
    if (x.structure) {
      // (another structure's cell with the same SMILES, R1's over R2's, copied over this one in Excel: the one whose picture is there)
      const home = m.row(x.r) === p.r && m.col(x.c) === p.c, shows = drawn(p.r, p.c, x.wrote, x, home);
      // (no telling which of several with its SMILES this is, by its picture or its place: its SMILES shows, and that is said)
      if (shows === null || (shows === undefined && !home && copies && typeof x.wrote === 'string' && copies.get(x.wrote) === null)) {
        if (cur) s.setCell(p.r, p.c, { ...cur, style: style?.numFmt === hidden ? tidy({ ...style, numFmt: undefined }) : style });
        out.unsure.push(keyOf(p.r, p.c));
        return;
      }
      s.setCell(p.r, p.c, { structure: savedStructure(shows?.structure ? shows : x)!, style });
      out.structures++;
      // a row grown to fit it here (Excel was given a set height): it keeps fitting (only the height its own row was fitted to)
      const h = s.rowHeights.get(p.r);
      if (h !== undefined && autoPx.get(x.r) === h) s.setRowHeight(p.r, undefined);
    } else if (x.computed) {
      // worked out by its property column again (if that column is still there)
      if (s.colDefs.has(p.c)) s.setCell(p.r, p.c, { style });
      else isChanged();
    } else if (x.formula) {
      // (its single cells as the grid lists them only while the cell is where the grid says: one a sort moved in Excel
      // takes its relative rows with it, as Excel's sort does)
      // (judged from the grid's name listing the formula's own row, never from a row guessed for it: Excel taking out a row
      // above the formula moves the formula's cell but not a row the name doesn't list)
      const own = m.rowListed ? m.rowListed(x.r) : m.row(x.r);
      const placed = own !== undefined && own === p.r && m.col(x.c) === p.c;
      // (its blocks' relative ends as the cells around it say how it got there, once its own row is known and it isn't there)
      // (its own row taken out, while its value is in another: cut and pasted there or sorted there first, which can't be told)
      const went = own === null ? 'gone' : own !== undefined && !placed ? wentOf(x, own, p) : undefined;
      const formula = moveFormula(x.formula, s.name, { row: x.r, col: x.c }, { row: p.r, col: p.c }, m, true, placed, went);
      if (formula === null) { isChanged(); return; }
      // (a legacy array formula fills its own block still, whatever size its result has; a size no block can have is none)
      const [rows, cols] = Array.isArray(x.array) ? x.array.map(Number) : [];
      const sound = Number.isInteger(rows) && Number.isInteger(cols) && rows >= 1 && cols >= 1 && x.r + rows <= MAX_ROWS && x.c + cols <= MAX_COLS;
      // (its last row and column as they are now: rows taken out of it, or put in, in Excel; one sorted there keeps its size)
      const now = (to: (i: number) => number | null, from: number, n: number, at: number, max: number): number => {
        for (let i = n - 1; placed && i > 0; i--) { if (!ends--) { ends = 0; return Math.min(n, max - at); } const end = to(from + i); if (typeof end === 'number') return end >= at ? Math.min(end - at + 1, max - at) : 1; } // bounded: the block's rows or columns, no more than the sheet's
        return placed ? 1 : Math.min(n, max - at);
      };
      const array = sound ? { rows: now((i) => m.row(i), x.r, rows, p.r, MAX_ROWS), cols: now((i) => m.col(i), x.c, cols, p.c, MAX_COLS) } : undefined;
      s.setCell(p.r, p.c, { input: formula, style, ...(array ? { array } : {}) });
      const put: PutBack = { x, r: p.r, c: p.c, formula, was: cur, cleared: [] };
      out.put.push(put);
      // the array it spilled was saved as values: the formula fills those cells again
      // (only a cell holding one of the values saved there, whichever place it is in now, so a sort or a
      // row put in among them in Excel still lets the formula fill them: a value that isn't one of them
      // was typed in Excel, and is kept, blocking the spill as it would in Excel, the maintainer's decision)
      if (x.spill) {
        const left = new Map<string, number>();
        for (const w of x.spillWrote ?? []) if (w !== null && w !== '') left.set(valueKey(w), (left.get(valueKey(w)) ?? 0) + 1);
        // down and across to where the block's last cell is now (rows put in among them move it)
        // (no further than the sheet goes, and through the sheet's cells there rather than every
        // place where those are fewer, so a damaged or made-up block can't hold the opening up)
        const spill = Array.isArray(x.spill) ? x.spill.map(Number) : [];
        const r2 = Math.min(MAX_ROWS - 1, Math.max(p.r + spill[0] - x.r, m.row(spill[0]) ?? 0));
        const c2 = Math.min(MAX_COLS - 1, Math.max(p.c + spill[1] - x.c, m.col(spill[1]) ?? 0));
        const places: number[] = [];
        // (none for a block that can't be read)
        if (!(r2 >= p.r && c2 >= p.c)) places.length = 0;
        else if ((r2 - p.r + 1) * (c2 - p.c + 1) <= s.cells.size) {
          for (let r = p.r; r <= r2; r++) for (let c = p.c; c <= c2; c++) places.push(keyOf(r, c));
        } else {
          for (const k of s.cells.keys()) { const r = rowOf(k), c = colOf(k); if (r >= p.r && r <= r2 && c >= p.c && c <= c2) places.push(k); }
          places.sort((a, b) => a - b);
        }
        // (a big array's: the values' numbers, as many as its block has cells besides the formula's,
        // counted only for the values of the cells here that may be cleared; a list that can't be read
        // or is longer than its block clears none, and is counted as changed, so the reader says so)
        let big: Map<number, number> | null = null;
        if (typeof x.spillHashes === 'string') {
          const wanted = new Set<number>();
          for (const k of places) {
            const y = s.cell(rowOf(k), colOf(k));
            if (y?.input && !y.input.startsWith('=')) wanted.add(spillHash(raw.get(k) ?? null));
          }
          const cells = (spill[0] - x.r + 1) * (spill[1] - x.c + 1) - 1;
          big = spillHashCounts(x.spillHashes, cells, wanted);
          if (!big) { big = new Map(); isChanged(); }
        }
        for (const k of places) {
          const r = rowOf(k), c = colOf(k);
          const y = s.cell(r, c);
          if ((r === p.r && c === p.c) || !y?.input || y.input.startsWith('=')) continue;
          // (a file saved before the values were noted has no list: those cells are cleared, as they were)
          if (big) {
            const h = spillHash(raw.get(keyOf(r, c)) ?? null);
            const n = big.get(h) ?? 0;
            if (!n) continue;
            big.set(h, n - 1);
          } else if (x.spillWrote) {
            const v = raw.get(keyOf(r, c)) ?? null;
            const key = v === null || v === '' ? '' : valueKey(v);
            const n = left.get(key) ?? 0;
            if (!n) continue;
            left.set(key, n - 1);
          }
          put.cleared.push([k, y]);
          s.setCell(r, c, { style: y.style });
        }
      }
    } else s.setCell(p.r, p.c, { ...cur, style });
    if (x.subtotal && x.subtotal === cur?.input && /^=SUBTOTAL\(/i.test(x.subtotal) && m.row(x.r) === p.r && m.col(x.c) === p.c) {
      s.setCell(p.r, p.c, { ...s.cell(p.r, p.c), subtotal: true });
    }
    if (x.compound && isCard(x.compound)) { const y = s.cell(p.r, p.c); s.setCell(p.r, p.c, { ...y, compound: x.compound }); }
  });
  // rows Excel had fitted, given to it as set heights: fitted rows again while Excel left them so
  // (after the cells, as setting a cell in a row takes its fit off)
  for (const [r, px] of ms.fitRows ?? []) {
    const to = m.row(r);
    if (to !== null && s.rowHeights.get(to) === px) { s.setRowHeight(to, undefined); s.setFittedRow(to, px); }
  }
  if (copies) {
    const got = restoreCopies(s, raw, copies, hidden, inArray, drawn);
    out.structures += got.structures;
    for (const k of got.unsure) out.unsure.push(k);
  }
  // a structure's SMILES that couldn't be put back is shown (its cell's format hid it under the picture)
  const shown = [...s.cells].filter(([k, cell]) => !cell.structure && cell.style?.numFmt === hidden && structureCols.has(colOf(k)) && typeof raw.get(k) === 'string');
  for (const [k, cell] of shown) s.setCell(rowOf(k), colOf(k), { ...cell, style: tidy({ ...cell.style, numFmt: undefined }) });
  return out;
}

/**
 * The saved structure whose picture is over a cell, if it was saved as this text; null where the picture may be that of
 * either of two different ones. `own`: the saved structure found to be in that cell, and `home`: it is where it was saved.
 */
export type Drawn = (r: number, c: number, wrote: Wrote, own?: ModelCell, home?: boolean) => ModelCell | null | undefined;

/**
 * A saved cell's structure, with the molfile it was read from, while it is one molfile and nothing more, as an SD file is
 * read: an SD file saves it back as read, so no line may end its record ($$$$…), and its first M  END is its last line,
 * with no data lines after it.
 */
function savedStructure(x: ModelCell): Structure | undefined {
  if (!x.structure) return undefined;
  const mb = x.source?.molblock;
  const lines = typeof mb === 'string' ? mb.replace(/\r\n?/g, '\n').split('\n') : [];
  const end = lines.findIndex((l, k) => k >= 4 && l.startsWith('M  END'));
  const one = end > 0 && lines.slice(end + 1).every((l) => !l.trim()) && !lines.some((l) => l.startsWith('$$$$'));
  return makeStructure(x.structure, one ? { molblock: mb as string, print: structurePrint(x.structure) } : undefined);
}

/**
 * Structure cells copied in Excel, to another column or sheet too: each cell with the SMILES a structure was saved as, still
 * in the format that hides it, is that structure again: the one whose picture came with it, where that is known. Where
 * different structures were saved as that SMILES (null) and no picture tells which, the SMILES is shown instead. Gives how many are structures again, and the cells that can't be told (`unsure`).
 */
export function restoreCopies(s: Sheet, raw: ReadonlyMap<number, Wrote>, copies: ReadonlyMap<string, ModelCell | null>, hidden: string, inArray: (r: number, c: number) => boolean = () => false, drawn: Drawn = () => undefined): { structures: number; unsure: number[] } {
  const out: { structures: number; unsure: number[] } = { structures: 0, unsure: [] };
  for (const [k, v] of raw) {
    const x = typeof v === 'string' && v !== '' ? copies.get(v) : undefined;
    if (x === undefined) continue;
    const r = rowOf(k), c = colOf(k), cell = s.cell(r, c);
    if (!cell || cell.structure || cell.input?.startsWith('=') || cell.style?.numFmt !== hidden || inArray(r, c)) continue;
    const shows = drawn(r, c, v), from = shows === undefined ? x : shows, structure = from && savedStructure(from);
    if (!structure) { s.setCell(r, c, { ...cell, style: tidy({ ...cell.style, numFmt: undefined }) }); if (!from) out.unsure.push(k); continue; }
    s.setCell(r, c, { structure, style: tidy({ ...cell.style, numFmt: from.fix?.numFmt ?? undefined }) });
    out.structures++;
  }
  return out;
}

/** A style without its unset parts (undefined when nothing is set); Formula Style set off (chem: false) is a setting, and stays. */
export function tidy(st: Record<string, unknown>): CellStyle | undefined {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(st)) if (v !== undefined && v !== null && (v !== false || k === 'chem')) out[k] = v;
  return Object.keys(out).length ? (out as CellStyle) : undefined;
}

