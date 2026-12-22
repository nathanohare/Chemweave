// The values Excel saved for formulas this program can't work out (a function it lacks, a 3D or
// table reference): each is kept from the file read, and written back as its formula's value
// while the formula and the cells it reads are as they were (and so are those of the other cells
// a legacy array formula fills). Excel works every formula out
// again on opening, but previews, phone viewers and scripts show the saved value (ECMA-376
// part 1, 18.3.1.96: a cell's v is its last calculated value), and would otherwise see this
// program's #NAME? where Excel had a number.

import type { Sheet, Workbook, Cell } from '../sheet/workbook';
import { CellError, isError, type Value } from '../sheet/values';
import { tokenize, type RefToken } from '../sheet/formula';
import { keyOf, rowOf, colOf, MAX_ROWS, MAX_COLS, inRange, rangesOverlap, type Range } from '../sheet/refs';
import type { DefinedName } from '../sheet/names';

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
 * The blocks of a sheet's legacy array formulas of more than one cell that fill none here (their
 * formulas being ones this program can't work out); those that do fill theirs are in spillOwner.
 */
function legacyBlocks(s: Sheet): { key: number; R: Range }[] {
  const out: { key: number; R: Range }[] = [];
  for (const [k, c] of s.cells) {
    const a = c.array;
    if (!a || a.rows * a.cols === 1 || !c.input?.startsWith('=') || s.spills.has(k)) continue;
    const r = rowOf(k), col = colOf(k);
    out.push({ key: k, R: { r1: r, c1: col, r2: Math.min(MAX_ROWS - 1, r + a.rows - 1), c2: Math.min(MAX_COLS - 1, col + a.cols - 1) } });
  }
  return out;
}

/**
 * For saving: freeBlock for each legacy array formula's cell, worked out once a sheet (null where
 * the cell holds none, or one that fills a block here).
 */
export function blockFinder(): (s: Sheet, k: number) => Range | null {
  const bySheet = new Map<Sheet, { others: { key: number; R: Range }[]; got: Map<number, Range | null> }>();
  return (s, k) => {
    const c = s.cells.get(k), a = c?.array;
    if (!a || a.rows * a.cols === 1 || !c.input?.startsWith('=') || s.spills.has(k)) return null;
    let on = bySheet.get(s);
    if (!on) bySheet.set(s, (on = { others: legacyBlocks(s), got: new Map() }));
    let R = on.got.get(k);
    if (R === undefined) on.got.set(k, (R = freeBlock(s, k, a, on.others)));
    return R;
  };
}

/** The cells of a legacy array formula's block (other than its own) with values kept from the file. */
export function keptBlockCells(s: Sheet, k: number): number[] {
  const cell = s.cells.get(k);
  const block = cell && kept.get(cell)?.block;
  if (!block || !cell.array) return [];
  return block.filter((b) => b.dr < cell.array!.rows && b.dc < cell.array!.cols).map((b) => keyOf(rowOf(k) + b.dr, colOf(k) + b.dc));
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

/** The most readings of names kept in one pass: a damaged file can have thousands of sheets with a name of their own, each reading every name again. */
const MAX_NAME_READS = 200_000;

/** What a formula (or a name's own formula) reads: its own references, and the names it uses. */
interface Reads {
  /** The references written in it. */
  refs: RefToken[];
  /** What the names it uses read, each once, with how many times it is used. */
  names: Map<Reads, number>;
  /**
   * What the names it uses stand for, theirs included (and which words of it are no name now, so one made later
   * counts): only a formula that uses a name is changed by a name being added or given another meaning.
   */
  used: number;
  /** How many references (and names looked through) it comes to with its names written out. */
  count: number;
  /** For the caches: one number for each, and the sheet it is on when a reference in it (or in its names) names none. */
  id: number;
  onSheet: boolean;
}

/** One key for what a formula or name reads on a sheet, the same for every sheet when it names its own. */
const readsKey = (s: Sheet, r: Reads): string => (r.onSheet ? `${r.id}|${s.uid}` : String(r.id));

/** A formula's text looked through once, whatever sheet it is on: its references, and the names and functions in it, each with how many times it is there. */
interface Words {
  refs: RefToken[];
  words: Map<string, number>;
}

/** Looks through a formula's text; null when what it reads isn't written in it. */
function wordsOf(text: string): Words | null {
  let toks;
  try { toks = tokenize(text.startsWith('=') ? text.slice(1) : text); } catch { return null; }
  const refs: RefToken[] = [], words = new Map<string, number>();
  for (const t of toks) {
    if (t.t === 'ref') refs.push(t.v);
    if (t.t !== 'name' && t.t !== 'fn') continue;
    // (what INDIRECT and OFFSET read is worked out, not written in the formula)
    if (t.t === 'fn' && (t.v === 'INDIRECT' || t.v === 'OFFSET')) return null;
    const low = t.v.toLowerCase();
    words.set(low, (words.get(low) ?? 0) + 1);
  }
  return { refs, words };
}

/**
 * What formulas read, with what the names they use read. Each name's formula is looked through once, and what it
 * reads worked out once (for each depth it is used at, and each sheet with names of its own) and kept for the whole
 * pass over the workbook, so any number of formulas using a name that uses others many times over cost one reading of it.
 */
class NameReader {
  private byName = new Map<Sheet | undefined, Map<string, DefinedName>>();
  private sigs = new Map<DefinedName, number>();
  private words = new Map<DefinedName, Words | null>();
  private got = new Map<Sheet | undefined, Map<DefinedName, (Reads | null | undefined)[]>>();
  private ids = 0;
  /** How many readings `got` keeps. */
  private readings = 0;

  constructor(book: Workbook) {
    for (const n of book.names) {
      let on = this.byName.get(n.sheet);
      if (!on) this.byName.set(n.sheet, (on = new Map()));
      const low = n.name.toLowerCase();
      if (!on.has(low)) on.set(low, n);
    }
  }

  private sigOf(n: DefinedName): number {
    let h = this.sigs.get(n);
    if (h === undefined) this.sigs.set(n, (h = nameSig(n)));
    return h;
  }

  private named(n: DefinedName, home: Sheet, depth: number): Reads | null {
    // (a sheet with no names of its own reads every name as the others like it do)
    const scope = this.byName.has(home) ? home : undefined;
    let on = this.got.get(scope);
    // (past the limit a name counts as one whose references can't be read here, as one with too many does)
    if (this.readings >= MAX_NAME_READS && on?.get(n)?.[depth] === undefined) return null;
    if (!on) this.got.set(scope, (on = new Map()));
    let list = on.get(n);
    if (!list) on.set(n, (list = []));
    let r = list[depth];
    if (r === undefined) {
      this.readings++;
      let words = this.words.get(n);
      if (words === undefined) this.words.set(n, (words = wordsOf(n.formula)));
      list[depth] = r = words && this.reads(home, words, depth);
    }
    return r;
  }

  /** What a formula on `home` reads, or null when it can't be read here. */
  read(home: Sheet, text: string): Reads | null {
    const words = wordsOf(text);
    return words && this.reads(home, words, 0);
  }

  private reads(home: Sheet, { refs, words }: Words, depth: number): Reads | null {
    const out: Reads = { refs, names: new Map(), used: 0, count: refs.length + 1, id: ++this.ids, onSheet: refs.some((r) => !r.sheet) };
    for (const [low, times] of words) {
      // (the formula's sheet's own name wins over the workbook's, as when it is worked out)
      const n = this.byName.get(home)?.get(low) ?? this.byName.get(undefined)?.get(low);
      out.used = (out.used + Math.imul(n ? this.sigOf(n) : hash(`no|${low}`), times)) >>> 0;
      if (!n) continue;
      const more = depth < 4 ? this.named(n, home, depth + 1) : null;
      if (!more) return null;
      out.names.set(more, (out.names.get(more) ?? 0) + times);
      out.used = (out.used + Math.imul(more.used, times)) >>> 0;
      out.count += more.count * times;
      out.onSheet ||= more.onSheet;
      // (names that each use other names many times over stand for a number of references growing with each
      // level, about 100 million for four levels of 100: past MAX_NAME_REFS read through all of them, the
      // formula counts as one whose references can't be read here; outside review of PR #1310)
      if (out.count > MAX_NAME_REFS) return null;
    }
    return out.count > MAX_NAME_REFS ? null : out;
  }
}

/** The most blocks a Reader keeps what it found in (the rest are added up again each time they are read). */
const MAX_RANGES = 200_000;

/** What the cells a formula reads hold now, as one number; and the formula cells with kept values among them. */
class Reader {
  private ranges = new Map<string, number>();
  /** Each sheet's values by column: the rows holding one and the running sums of their numbers (so a range's is two lookups a column, however many ranges are read). */
  private index = new Map<Sheet, Map<number, { rows: number[]; pre: number[] }>>();
  /** What each name's references hold, by readsKey. */
  private named = new Map<string, number>();
  constructor(private book: Workbook) {}

  /** What everything a formula reads holds, its names' references counted as many times as they are used. */
  all(s: Sheet, r: Reads): number {
    let h = this.sig(s, r.refs);
    for (const [n, times] of r.names) {
      const key = readsKey(s, n);
      let got = this.named.get(key);
      if (got === undefined) this.named.set(key, (got = this.all(s, n)));
      h = (h + Math.imul(got, times)) >>> 0;
    }
    return h;
  }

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
  const reader = new Reader(book), names = new NameReader(book);
  let unreadable = false;
  for (const [s, list] of values) {
    for (const [k, fv] of list) {
      const cell = s.cells.get(k);
      const now = s.values.get(k);
      if (!cell?.input?.startsWith('=') || !isError(now)) continue;
      const value = valueOf(fv);
      const block = cell.array && cell.array.rows * cell.array.cols > 1 ? blockValues(s, k, cell.array, list) : undefined;
      if (!differs(value, now) && !block) continue;
      const reads = names.read(s, cell.input);
      if (!reads) unreadable = true;
      kept.set(cell, { value, sig: reads ? (reader.all(s, reads) + reads.used) >>> 0 : null, ...(block ? { block } : {}) });
    }
  }
  if (unreadable) bookSigs.set(book, inputsSig(book));
}

/**
 * For saving: the kept value of a formula cell, while its formula and what it reads are unchanged
 * and it still gives an error here (undefined otherwise: the cell's own value is saved).
 */
export function fileValues(book: Workbook, blocks: (s: Sheet, k: number) => Range | null = blockFinder()): (s: Sheet, k: number) => Value | undefined {
  const reader = new Reader(book), names = new NameReader(book);
  let bookSig: number | undefined;
  // the cells with kept values and the other formula cells, by sheet (a kept value read through them stays only
  // while those that have one do: a formula between with no kept value of its own passes it on)
  // (as a list and a set, so a range is looked through cell by cell when it is the smaller)
  let formulaKeys: Map<Sheet, { list: number[]; set: Set<number> }> | null = null;
  const formulaCells = () => {
    if (formulaKeys) return formulaKeys;
    formulaKeys = new Map();
    for (const s of book.sheets) {
      const list: number[] = [];
      for (const [k, c] of s.cells) if (kept.has(c) || c.input?.startsWith('=')) list.push(k);
      if (list.length) formulaKeys.set(s, { list, set: new Set(list) });
    }
    return formulaKeys;
  };
  /** Collects the formula cells inside the ranges a formula reads. */
  const collect = (into: [Sheet, number | Reads][]) => (sheet: Sheet, r1: number, c1: number, r2: number, c2: number) => {
    const on = formulaCells().get(sheet);
    if (!on) return;
    if ((r2 - r1 + 1) * (c2 - c1 + 1) <= on.list.length) {
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (on.set.has(keyOf(r, c))) into.push([sheet, keyOf(r, c)]);
      return;
    }
    for (const x of on.list) {
      const row = rowOf(x), col = colOf(x);
      if (row >= r1 && row <= r2 && col >= c1 && col <= c2) into.push([sheet, x]);
    }
  };
  /** What was looked through, formula cells and names (by readsKey): whether every kept value it reads, through any others, is as it was (its own too). */
  const holds = new Map<Cell | string, boolean>();
  /** Whether what a formula with a kept value reads is as it was, its own cells and names only; puts what it reads that may hold others in `left`. */
  const same = (s: Sheet, cell: Cell, entry: Kept, left: [Sheet, number | Reads][]): boolean => {
    if (entry.sig === null) {
      bookSig ??= inputsSig(book);
      return bookSig === bookSigs.get(book);
    }
    const reads = names.read(s, cell.input ?? '');
    if (!reads || ((reader.all(s, reads) + reads.used) >>> 0) !== entry.sig) return false;
    look(s, reads, left);
    return true;
  };
  /** Puts the formula cells and names a formula or name reads in `left`. */
  const look = (sheet: Sheet, r: Reads, left: [Sheet, number | Reads][]): void => {
    reader.sig(sheet, r.refs, collect(left));
    for (const n of r.names.keys()) left.push([sheet, n]);
  };
  /**
   * Whether a cell's kept value, and those among what it reads (through names and formulas with none of their own), are
   * as they were. Each cell and name is looked through once in all, whatever comes of it: when one changed, all those
   * being looked through read it, and so do those waiting. What reads each other in a loop holds or not together, so one
   * found to read back something still open waits until all of the loop is looked through (Tarjan's strongly connected
   * components). The ones open are in a list, not in calls inside calls: a chain of thousands doesn't run out of stack.
   */
  const valid = (s: Sheet, k: number): boolean => {
    interface Open { node: Cell | string; left: [Sheet, number | Reads][]; at: number; low: number }
    const open: Open[] = [], waiting: (Cell | string)[] = [], met = new Map<Cell | string, number>();
    const visit = (sheet: Sheet, x: number | Reads): boolean => {
      const node = typeof x === 'number' ? sheet.cells.get(x) : readsKey(sheet, x);
      if (!node) return true;
      const known = holds.get(node);
      if (known !== undefined) return known;
      const at = met.get(node);
      if (at !== undefined) {
        const top = open[open.length - 1];
        top.low = Math.min(top.low, at);
        return true;
      }
      const left: [Sheet, number | Reads][] = [];
      open.push({ node, left, at: met.size, low: met.size });
      met.set(node, met.size);
      waiting.push(node);
      if (typeof x !== 'number') { look(sheet, x, left); return true; }
      const cell = node as Cell, entry = kept.get(cell);
      if (entry) return same(sheet, cell, entry, left);
      // (one that can't be read here, as INDIRECT's, is not looked through)
      const reads = cell.input?.startsWith('=') ? names.read(sheet, cell.input) : null;
      if (reads) look(sheet, reads, left);
      return true;
    };
    let ok = visit(s, k);
    while (ok && open.length) {
      const top = open[open.length - 1];
      const next = top.left.pop();
      if (next) { ok = visit(...next); continue; }
      open.pop();
      if (top.low < top.at) {
        const up = open[open.length - 1];
        up.low = Math.min(up.low, top.low);
        continue;
      }
      for (let node = waiting.pop(); node !== undefined; node = waiting.pop()) {
        holds.set(node, true);
        if (node === top.node) break;
      }
    }
    if (!ok) for (const node of waiting) holds.set(node, false);
    return ok;
  };
  // the cells of legacy array formulas' blocks with kept values, by sheet: their formula's cell, and the value
  let members: Map<Sheet, Map<number, [number, Value]>> | null = null;
  const memberOf = (s: Sheet, k: number) => {
    if (!members) {
      members = new Map();
      for (const sh of book.sheets) {
        const m = new Map<number, [number, Value]>();
        for (const [at, c] of sh.cells) {
          const block = kept.get(c)?.block;
          if (!block || !c.array) continue;
          for (const b of block) if (b.dr < c.array.rows && b.dc < c.array.cols) m.set(keyOf(rowOf(at) + b.dr, colOf(at) + b.dc), [at, b.value]);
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
