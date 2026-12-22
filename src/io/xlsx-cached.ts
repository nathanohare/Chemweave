// The values Excel saved for formulas this program can't work out (a function it lacks, a 3D or
// table reference): each is kept from the file read, and written back as its formula's value
// while the formula and the cells it reads are as they were (and so are those of the other cells
// a legacy array formula fills). Excel works every formula out
// again on opening, but previews, phone viewers and scripts show the saved value (ECMA-376
// part 1, 18.3.1.96: a cell's v is its last calculated value), and would otherwise see this
// program's #NAME? where Excel had a number.

import type { Sheet, Workbook, Cell } from '../sheet/workbook';
import { CellError, isError, type Value } from '../sheet/values';
import { formulaRefs, tokenize, type RefToken } from '../sheet/formula';
import { keyOf, rowOf, colOf, MAX_ROWS, MAX_COLS, inRange, rangesOverlap, type Range } from '../sheet/refs';
import { resolveName } from '../sheet/names';
import { pushAll } from './min-max';

/** A formula cell's value as the file had it (an error by its code). */
export interface FileValue {
  v: number | string | boolean;
  error?: boolean;
}

interface Kept {
  value: Value;
  /** What the cells the formula reads held when the file was read (null: its references can't be read here). */
  sig: number | null;
  /** A legacy array formula's: the values of the other cells of its block, by their place from its cell. */
  block?: { dr: number; dc: number; value: Value }[];
}

/** Kept values by the cell they belong to: an edited cell is a new one, and has none. */
const kept = new WeakMap<Cell, Kept>();
/** For formulas whose references can't be read here: every cell's input when the file was read. */
const bookSigs = new WeakMap<Workbook, number>();

/**
 * How many rows and columns the file says a dynamic array formula's cell fills, for a formula this program can't work
 * out (which fills none here): what A1# stands for then.
 */
const fileSpills = new WeakMap<Cell, { rows: number; cols: number }>();

/** Notes the block a dynamic array formula's cell fills in the file read. */
export function noteFileSpill(cell: Cell | undefined, R: Range): void {
  if (cell) fileSpills.set(cell, { rows: R.r2 - R.r1 + 1, cols: R.c2 - R.c1 + 1 });
}

/**
 * The block a formula's cell filled in the file: a legacy array formula's, or a dynamic array formula's this program
 * can't work out (an error here that fills none).
 */
function blockSize(s: Sheet, k: number, c: Cell | undefined): { rows: number; cols: number } | undefined {
  if (!c) return undefined;
  return c.array ?? (c.input?.startsWith('=') && !s.spills.has(k) && isError(s.values.get(k)) ? fileSpills.get(c) : undefined);
}

/** A number for a piece of text (FNV-1a). */
function hash(text: string, h = 0x811c9dc5): number {
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const valueText = (v: Value): string =>
  v === null ? '' : isError(v) ? `e${v.code}` : typeof v === 'string' ? `s${v}` : typeof v === 'boolean' ? `b${v}` : `n${v}`;

/** What a defined name stands for, as one number: a name given another meaning (a constant too) changes it. */
const nameSig = (n: { name: string; sheet?: { uid: unknown } | null; formula: string }): number => hash(`${n.name.toLowerCase()}|${n.sheet ? String(n.sheet.uid) : ''}|${n.formula}`);

/** What all the workbook's defined names stand for, as one number. */
function namesSig(book: Workbook): number {
  let h = 0;
  for (const n of book.names) h = (h + nameSig(n)) >>> 0;
  return h;
}

/** Every cell's input in the workbook, and its names' meanings, as one number. */
function inputsSig(book: Workbook): number {
  let h = namesSig(book);
  book.sheets.forEach((s, i) => {
    for (const [k, c] of s.cells) h = (h + hash(`${i}|${k}|${c.input ?? ''}|${c.structure?.id ?? ''}`)) >>> 0;
  });
  return h;
}

const valueOf = (fv: FileValue): Value => (fv.error ? new CellError(String(fv.v)) : fv.v);

/** Whether the file's value is other than the error worked out here. */
const differs = (v: Value, now: Value | undefined): boolean => isError(now) && !(isError(v) && v.code === now.code);

/**
 * The block a legacy array formula fills, while nothing is in its way there (a typed value, a
 * structure, another formula or array, another legacy array's block, a merged block, a table,
 * where Excel allows no array formula of more than one cell) and it ends on the sheet; else null.
 * `others` are the blocks of the sheet's other legacy array formulas that fill none here
 * (legacyBlocks); left out, they are found.
 */
export function freeBlock(s: Sheet, key: number, size: { rows: number; cols: number }, others: readonly { key: number; R: Range }[] = legacyBlocks(s)): Range | null {
  const r0 = rowOf(key), c0 = colOf(key);
  if (r0 + size.rows > MAX_ROWS || c0 + size.cols > MAX_COLS) return null;
  const R: Range = { r1: r0, c1: c0, r2: r0 + size.rows - 1, c2: c0 + size.cols - 1 };
  if (s.merges.some((m) => rangesOverlap(m, R))) return null;
  if (s.tables.some((t) => rangesOverlap(t.range, R))) return null;
  if (others.some((o) => o.key !== key && rangesOverlap(o.R, R))) return null;
  const inTheWay = (k: number) => {
    if (k === key || !inRange(R, rowOf(k), colOf(k))) return false;
    const c = s.cells.get(k);
    return !!(c?.input || c?.structure) || s.formulas.has(k) || s.spillOwner.has(k);
  };
  // (cell by cell through the block, or through the sheet's cells, whichever is fewer)
  if (size.rows * size.cols <= s.cells.size + s.formulas.size + s.spillOwner.size) {
    for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) if (inTheWay(keyOf(r, c))) return null;
    return R;
  }
  for (const k of s.cells.keys()) if (inTheWay(k)) return null;
  for (const k of s.formulas.keys()) if (inTheWay(k)) return null;
  for (const k of s.spillOwner.keys()) if (inTheWay(k)) return null;
  return R;
}

/**
 * The blocks of a sheet's array formulas of more than one cell that fill none here (their
 * formulas being ones this program can't work out); those that do fill theirs are in spillOwner.
 */
function legacyBlocks(s: Sheet): { key: number; R: Range }[] {
  const out: { key: number; R: Range }[] = [];
  for (const [k, c] of s.cells) {
    const a = blockSize(s, k, c);
    if (!a || a.rows * a.cols === 1 || !c.input?.startsWith('=') || s.spills.has(k)) continue;
    const r = rowOf(k), col = colOf(k);
    out.push({ key: k, R: { r1: r, c1: col, r2: Math.min(MAX_ROWS - 1, r + a.rows - 1), c2: Math.min(MAX_COLS - 1, col + a.cols - 1) } });
  }
  return out;
}

/**
 * For saving: freeBlock for each cell of an array formula this program can't work out, worked out once a sheet (null where
 * the cell holds none, or one that fills a block here).
 */
export function blockFinder(): (s: Sheet, k: number) => Range | null {
  const bySheet = new Map<Sheet, { others: { key: number; R: Range }[]; got: Map<number, Range | null> }>();
  return (s, k) => {
    const c = s.cells.get(k), a = blockSize(s, k, c);
    if (!a || a.rows * a.cols === 1 || !c?.input?.startsWith('=') || s.spills.has(k)) return null;
    let on = bySheet.get(s);
    if (!on) bySheet.set(s, (on = { others: legacyBlocks(s), got: new Map() }));
    let R = on.got.get(k);
    if (R === undefined) on.got.set(k, (R = freeBlock(s, k, a, on.others)));
    return R;
  };
}

/** The cells of an array formula's block (other than its own) with values kept from the file. */
export function keptBlockCells(s: Sheet, k: number): number[] {
  const cell = s.cells.get(k);
  const block = cell && kept.get(cell)?.block, size = blockSize(s, k, cell);
  if (!block || !size) return [];
  return block.filter((b) => b.dr < size.rows && b.dc < size.cols).map((b) => keyOf(rowOf(k) + b.dr, colOf(k) + b.dc));
}

/** The other cells of a legacy array formula's block whose values in the file differ from the errors worked out here. */
function blockValues(s: Sheet, k: number, size: { rows: number; cols: number }, list: Map<number, FileValue>): Kept['block'] {
  const r0 = rowOf(k), c0 = colOf(k);
  const out: NonNullable<Kept['block']> = [];
  const take = (x: number, fv: FileValue) => {
    const dr = rowOf(x) - r0, dc = colOf(x) - c0;
    if (x === k || dr < 0 || dc < 0 || dr >= size.rows || dc >= size.cols) return;
    const value = valueOf(fv);
    // (a block this program fills with no array, its formula being one it can't read, holds nothing here)
    const now = s.values.get(x);
    if (now === undefined ? isError(s.values.get(k)) && !s.spills.has(k) && !s.spillOwner.has(x) : differs(value, now)) out.push({ dr, dc, value });
  };
  if (size.rows * size.cols <= list.size) {
    for (let dr = 0; dr < size.rows; dr++) for (let dc = 0; dc < size.cols; dc++) {
      const x = keyOf(r0 + dr, c0 + dc);
      const fv = list.get(x);
      if (fv) take(x, fv);
    }
  } else for (const [x, fv] of list) take(x, fv);
  return out.length ? out : undefined;
}

/** The most references (and names looked through) one formula's references are gathered from, its names' included. */
const MAX_NAME_REFS = 100_000;

/**
 * The references a formula reads, with those of the names it uses (null when it can't be read here). `used`
 * gathers what the names it uses stand for (and which words of it are no name now, so one made later counts):
 * only a formula that uses a name is changed by a name being added or given another meaning.
 */
function refsOf(book: Workbook, home: Sheet, text: string, depth = 0, used?: { h: number }, budget = { left: MAX_NAME_REFS }): RefToken[] | null {
  let toks;
  try { toks = tokenize(text.startsWith('=') ? text.slice(1) : text); } catch { return null; }
  const refs = formulaRefs(text);
  // (names that each use other names many times over stand for a number of references growing with each
  // level, about 100 million for four levels of 100: past MAX_NAME_REFS read through all of them, the
  // formula counts as one whose references can't be read here; outside review of PR #1310)
  budget.left -= refs.length + 1;
  if (budget.left < 0) return null;
  for (const t of toks) {
    if (t.t !== 'name' && t.t !== 'fn') continue;
    // (what INDIRECT and OFFSET read is worked out, not written in the formula)
    if (t.t === 'fn' && (t.v === 'INDIRECT' || t.v === 'OFFSET')) return null;
    // (the formula's sheet's own name wins over the workbook's, as when it is worked out)
    const n = resolveName(book.names, t.v, home);
    if (used) used.h = (used.h + (n ? nameSig(n) : hash(`no|${t.v.toLowerCase()}`))) >>> 0;
    if (!n) continue;
    const more = depth < 4 ? refsOf(book, n.sheet ?? home, n.formula, depth + 1, used, budget) : null;
    if (!more) return null;
    pushAll(refs, more);
  }
  return refs;
}

/** The most blocks a Reader keeps what it found in (the rest are added up again each time they are read). */
const MAX_RANGES = 200_000;

/** What the cells a formula reads hold now, as one number; and the formula cells with kept values among them. */
class Reader {
  private ranges = new Map<string, number>();
  /** Each sheet's values by column: the rows holding one and the running sums of their numbers (so a range's is two lookups a column, however many ranges are read). */
  private index = new Map<Sheet, Map<number, { rows: number[]; pre: number[] }>>();
  constructor(private book: Workbook) {}

  private columns(sheet: Sheet): Map<number, { rows: number[]; pre: number[] }> {
    let cols = this.index.get(sheet);
    if (cols) return cols;
    const by = new Map<number, [number, number][]>();
    for (const [k, v] of sheet.values) {
      if (v === null) continue;
      const c = colOf(k);
      const list = by.get(c);
      const item: [number, number] = [rowOf(k), hash(`${k}|${valueText(v)}`)];
      if (list) list.push(item); else by.set(c, [item]);
    }
    cols = new Map();
    for (const [c, list] of by) {
      list.sort((a, b) => a[0] - b[0]);
      let run = 0;
      cols.set(c, { rows: list.map((x) => x[0]), pre: list.map((x) => (run = (run + x[1]) >>> 0)) });
    }
    this.index.set(sheet, cols);
    return cols;
  }

  /** What the values in a block add up to (each cell's number from its place and value, a gap holding none). */
  private sum(sheet: Sheet, r1: number, c1: number, r2: number, c2: number): number {
    const cols = this.columns(sheet);
    const bound = (rows: number[], x: number) => {
      let lo = 0, hi = rows.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid] < x) lo = mid + 1; else hi = mid; }
      return lo;
    };
    let t = 0;
    const one = (e: { rows: number[]; pre: number[] } | undefined) => {
      if (!e) return;
      const a = bound(e.rows, r1), b = bound(e.rows, r2 + 1);
      if (b > a) t = (t + e.pre[b - 1] - (a > 0 ? e.pre[a - 1] : 0)) >>> 0;
    };
    if (c2 - c1 + 1 <= cols.size) for (let c = c1; c <= c2; c++) one(cols.get(c));
    else for (const [c, e] of cols) if (c >= c1 && c <= c2) one(e);
    return t;
  }

  sig(s: Sheet, refs: RefToken[], keptIn?: (s: Sheet, r1: number, c1: number, r2: number, c2: number) => void): number {
    let h = 0;
    for (const r of refs) {
      const sheets = r.sheet ? this.sheetsOf(r.sheet) : [s];
      if (!sheets.length) { h = (h + hash(`missing ${r.sheet}`)) >>> 0; continue; }
      for (const sheet of sheets) h = (h + this.one(sheet, r, keptIn)) >>> 0;
    }
    return h;
  }

  /** The sheets a reference's sheet part names: one, or each of a 3-D reference's ('Jan:Mar'!B2) from first to last. */
  private sheetsOf(name: string): Sheet[] {
    const one = this.book.sheetNamed(name);
    if (one) return [one];
    const at = name.indexOf(':');
    if (at < 0) return [];
    const i = this.book.sheets.indexOf(this.book.sheetNamed(name.slice(0, at)) as Sheet);
    const j = this.book.sheets.indexOf(this.book.sheetNamed(name.slice(at + 1)) as Sheet);
    if (i < 0 || j < 0) return [];
    return this.book.sheets.slice(Math.min(i, j), Math.max(i, j) + 1);
  }

  private one(sheet: Sheet, r: RefToken, keptIn?: (s: Sheet, r1: number, c1: number, r2: number, c2: number) => void): number {
    const b = r.b ?? r.a;
    let r1 = Math.min(r.a.row, b.row), r2 = r.kind === 'cols' ? MAX_ROWS - 1 : Math.max(r.a.row, b.row);
    let c1 = Math.min(r.a.col, b.col), c2 = Math.max(r.a.col, b.col);
    // (A1#: the whole block A1's array spills into now, not A1 alone)
    const sp = r.spill ? sheet.spills.get(keyOf(r.a.row, r.a.col)) : undefined;
    if (sp) ({ r1, c1, r2, c2 } = sp);
    else if (r.spill) {
      // (an array this program can't work out: the block the file gave it, so a value typed in the block counts)
      const cell = sheet.cells.get(keyOf(r.a.row, r.a.col)), size = cell && fileSpills.get(cell);
      if (size) { r2 = Math.min(MAX_ROWS, r1 + size.rows) - 1; c2 = Math.min(MAX_COLS, c1 + size.cols) - 1; }
    }
    const id = `${sheet.uid}|${r1}|${c1}|${r2}|${c2}`;
    let got = this.ranges.get(id);
    if (got === undefined) {
      // (an empty sheet's blocks hold nothing, and are not kept; nor more blocks than MAX_RANGES, as a
      // 3-D reference reads each sheet it spans: many such formulas over many sheets would fill the memory)
      got = sheet.values.size ? this.sum(sheet, r1, c1, r2, c2) : 0;
      if (sheet.values.size && this.ranges.size < MAX_RANGES) this.ranges.set(id, got);
    }
    keptIn?.(sheet, r1, c1, r2, c2);
    return hash(`${id}|${got}`);
  }
}

/**
 * After a file is read and worked out: keep the file's value for each formula that gives an
 * error here but had another value in the file. `values` are the formula cells' values in the
 * file, with those of the other cells legacy array formulas fill.
 */
export function keepFileValues(book: Workbook, values: Map<Sheet, Map<number, FileValue>>): void {
  const reader = new Reader(book);
  let unreadable = false;
  for (const [s, list] of values) {
    for (const [k, fv] of list) {
      const cell = s.cells.get(k);
      const now = s.values.get(k);
      if (!cell?.input?.startsWith('=') || !isError(now)) continue;
      const value = valueOf(fv);
      const size = blockSize(s, k, cell);
      const block = size && size.rows * size.cols > 1 ? blockValues(s, k, size, list) : undefined;
      if (!differs(value, now) && !block) continue;
      const used = { h: 0 };
      const refs = refsOf(book, s, cell.input, 0, used);
      if (!refs) unreadable = true;
      kept.set(cell, { value, sig: refs ? (reader.sig(s, refs) + used.h) >>> 0 : null, ...(block ? { block } : {}) });
    }
  }
  if (unreadable) bookSigs.set(book, inputsSig(book));
}

/** A block of cells a formula reads. */
interface Block { sheet: Sheet; r1: number; c1: number; r2: number; c2: number }

/** The formula cells of a column: their rows in order, and for each the next one not known to be unchanged (itself, while it isn't; past the last, their number). */
interface FormulaCol { col: number; rows: number[]; next: number[] }

/** The most steps through the ranges formulas read, and the most blocks of cells the formulas being looked through hold, when saving. */
const MAX_STEPS = 50_000_000;
const MAX_OPEN_BLOCKS = 1_000_000;

/** The first of n places in order for which `ok` holds (n when none does). */
function firstAt(n: number, ok: (i: number) => boolean): number {
  let lo = 0, hi = n;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ok(mid)) hi = mid; else lo = mid + 1; }
  return lo;
}

/** The first formula cell of a column from this one on that isn't known to be unchanged (shortening the way for the next look). */
function notKnown(on: FormulaCol, at: number): number {
  while (on.next[at] !== at) at = on.next[at] = on.next[on.next[at]];
  return at;
}

/**
 * For saving: the kept value of a formula cell, while its formula and what it reads are unchanged
 * and it still gives an error here (undefined otherwise: the cell's own value is saved).
 */
export function fileValues(book: Workbook, blocks: (s: Sheet, k: number) => Range | null = blockFinder()): (s: Sheet, k: number) => Value | undefined {
  const reader = new Reader(book);
  const done = new Map<Cell, boolean>();
  let bookSig: number | undefined;
  // the cells with kept values and the other formula cells, by sheet and column (a kept value read through them stays
  // only while those that have one do: a formula between with no kept value of its own passes it on)
  let formulaCols: Map<Sheet, FormulaCol[]> | null = null;
  const columnsOf = (sheet: Sheet): FormulaCol[] => {
    if (!formulaCols) {
      formulaCols = new Map();
      for (const s of book.sheets) {
        const by = new Map<number, number[]>();
        for (const [k, c] of s.cells) {
          if (!kept.has(c) && !c.input?.startsWith('=')) continue;
          const rows = by.get(colOf(k));
          if (rows) rows.push(rowOf(k)); else by.set(colOf(k), [rowOf(k)]);
        }
        formulaCols.set(s, [...by].sort((a, b) => a[0] - b[0]).map(([col, rows]) => {
          rows.sort((a, b) => a - b);
          return { col, rows, next: rows.map((_, i) => i).concat(rows.length) };
        }));
      }
    }
    return formulaCols.get(sheet) ?? [];
  };
  /** Steps left for looking through ranges, for all the workbook's formulas. */
  let steps = MAX_STEPS;
  /**
   * The formula cells in the ranges a formula reads, found one at a time as they are asked for: thousands of formulas
   * each reading the whole range above it would fill the memory if each had its cells listed. Those known to be
   * unchanged are passed over.
   */
  function* cellsIn(ranges: Block[]): Generator<{ sheet: Sheet; on: FormulaCol; at: number }, void> {
    for (const { sheet, r1, c1, r2, c2 } of ranges) {
      const cols = columnsOf(sheet);
      for (let i = firstAt(cols.length, (x) => cols[x].col >= c1); i < cols.length && cols[i].col <= c2; i++) {
        const on = cols[i];
        steps--;
        for (let at = notKnown(on, firstAt(on.rows.length, (x) => on.rows[x] >= r1)); at < on.rows.length && on.rows[at] <= r2; at = notKnown(on, at + 1)) {
          steps--;
          yield { sheet, on, at };
        }
      }
    }
  }
  /**
   * The blocks of cells a formula reads (none for one that can't be read here, as INDIRECT's, which is not looked
   * through); null for a kept value whose own cells changed.
   */
  const blocksRead = (s: Sheet, cell: Cell): Block[] | null => {
    const entry = kept.get(cell);
    const into: Block[] = [];
    if (entry?.sig === null) {
      bookSig ??= inputsSig(book);
      return bookSig === bookSigs.get(book) ? into : null;
    }
    const used = { h: 0 };
    const refs = entry || cell.input?.startsWith('=') ? refsOf(book, s, cell.input ?? '', 0, used) ?? [] : [];
    const sig = (reader.sig(s, refs, (sheet, r1, c1, r2, c2) => into.push({ sheet, r1, c1, r2, c2 })) + used.h) >>> 0;
    return entry && sig !== entry.sig ? null : into;
  };
  /**
   * Whether a cell's kept value, and the kept values among what it reads (through formulas with none of their own),
   * are as they were. The formulas being looked through are held in a list, not in calls inside calls: a chain of
   * thousands of formulas each reading the next doesn't run out of stack. Past MAX_STEPS or MAX_OPEN_BLOCKS the
   * value counts as changed (Excel works it out again on opening).
   */
  const valid = (s: Sheet, k: number): boolean => {
    const first = s.cells.get(k);
    if (!first || !kept.has(first)) return true;
    const had = done.get(first);
    if (had !== undefined) return had;
    /** The formulas being looked through, each read by the one before it. `low`: the first of them it reads again, in a loop. */
    const open: { cell: Cell; on?: FormulaCol; at: number; inside: ReturnType<typeof cellsIn>; blocks: number; low: number; loops: number }[] = [];
    const depth = new Map<Cell, number>();
    /** Formulas looked through that read one still open: as they were only if that one is. */
    const loops: { cell: Cell; on?: FormulaCol; at: number }[] = [];
    let blocks = 0;
    // (one that changed changes every one of those open, as each reads the next, and those that read one of them)
    const changed = (): false => {
      for (const o of open) done.set(o.cell, false);
      for (const o of loops) done.set(o.cell, false);
      return false;
    };
    const begin = (sheet: Sheet, cell: Cell, on?: FormulaCol, at = 0): boolean => {
      const read = blocksRead(sheet, cell);
      blocks += read?.length ?? 0;
      depth.set(cell, open.length);
      open.push({ cell, on, at, inside: cellsIn(read ?? []), blocks: read?.length ?? 0, low: open.length, loops: loops.length });
      return !!read && blocks <= MAX_OPEN_BLOCKS;
    };
    const known = (o: { cell: Cell; on?: FormulaCol; at: number }) => {
      done.set(o.cell, true);
      depth.delete(o.cell);
      if (o.on) o.on.next[o.at] = o.at + 1;
    };
    if (!begin(s, first)) return changed();
    while (open.length) {
      const top = open[open.length - 1];
      const got = top.inside.next();
      if (steps < 0) return changed();
      if (!got.done) {
        const { sheet, on, at } = got.value;
        const cell = sheet.cells.get(keyOf(on.rows[at], on.col))!;
        const was = done.get(cell), loop = depth.get(cell);
        if (was === false) return changed();
        if (was) { on.next[at] = at + 1; continue; }
        if (loop !== undefined) top.low = Math.min(top.low, loop);
        else if (!begin(sheet, cell, on, at)) return changed();
        continue;
      }
      open.pop();
      blocks -= top.blocks;
      if (top.low < open.length) {
        // (it reads one still open)
        open[open.length - 1].low = Math.min(open[open.length - 1].low, top.low);
        depth.set(top.cell, top.low);
        loops.push(top);
        continue;
      }
      known(top);
      while (loops.length > top.loops) known(loops.pop()!);
    }
    return true;
  };
  // the cells of legacy array formulas' blocks with kept values, by sheet: their formula's cell, and the value
  let members: Map<Sheet, Map<number, [number, Value]>> | null = null;
  const memberOf = (s: Sheet, k: number) => {
    if (!members) {
      members = new Map();
      for (const sh of book.sheets) {
        const m = new Map<number, [number, Value]>();
        for (const [at, c] of sh.cells) {
          const block = kept.get(c)?.block, size = block && blockSize(sh, at, c);
          if (!block || !size) continue;
          for (const b of block) if (b.dr < size.rows && b.dc < size.cols) m.set(keyOf(rowOf(at) + b.dr, colOf(at) + b.dc), [at, b.value]);
        }
        if (m.size) members.set(sh, m);
      }
    }
    return members.get(s)?.get(k);
  };
  return (s, k) => {
    const now = s.values.get(k);
    // (a cell of a legacy array formula's block that holds no array here has no value at all)
    if (now !== undefined && !isError(now)) return undefined;
    const cell = s.cells.get(k);
    const entry = cell ? kept.get(cell) : undefined;
    if (entry) return valid(s, k) ? entry.value : undefined;
    // a cell its array formula fills (while nothing has been typed there)
    const m = cell?.input ? undefined : memberOf(s, k);
    if (!m || !isError(s.values.get(m[0])) || !valid(s, m[0])) return undefined;
    // (a cell with no value here is one of a block that holds no array here: kept while nothing is in the block's way)
    if (now === undefined && !blocks(s, m[0])) return undefined;
    return m[1];
  };
}
