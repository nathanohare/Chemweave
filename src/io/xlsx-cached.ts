// The values Excel saved for formulas this program can't work out (a function it lacks, a 3D or
// table reference): each is kept from the file read, and written back as its formula's value
// while the formula and the cells it reads are as they were (and so are those of the other cells
// a legacy array formula fills). Excel works every formula out
// again on opening, but previews, phone viewers and scripts show the saved value (ECMA-376
// part 1, 18.3.1.96: a cell's v is its last calculated value), and would otherwise see this
// program's #NAME? where Excel had a number.

import { pushAll } from './min-max';
import { firstCell, sumRangesFrom, sumRangesIn, type Sheet, type Workbook, type Cell } from '../sheet/workbook';
import { CellError, isError, type Value } from '../sheet/values';
import { nameParts, parseFormula, tokenize, type Node, type Token, type RefToken } from '../sheet/formula';
import { formulaParts } from '../sheet/formula-parts';
import { DAYS_1900_TO_1904, holdsDate } from '../sheet/numfmt';
import { cellName, quoteSheet, keyOf, rowOf, colOf, MAX_ROWS, MAX_COLS, inRange, rangesOverlap, type Range } from '../sheet/refs';
import { isRelativeName, type DefinedName } from '../sheet/names';

/** What Excel works out anew each time a workbook is opened. */
const VOLATILE = /\b(?:TODAY|NOW|RAND|RANDBETWEEN|RANDARRAY)\s*\(/i;

/** Said of formulas that keep the file's value because they read a date as a number in a workbook counting its days from 1904. */
export function datesNote(cells: { sheet: Sheet; key: number }[]): string[] {
  if (!cells.length) return [];
  const some = cells.slice(0, 5).map(({ sheet, key }) => `${quoteSheet(sheet.name)}!${cellName(rowOf(key), colOf(key))}`), more = cells.length - some.length, many = cells.length > 1;
  return [`This workbook counts its days from 1904, and Chemweave counts them from 1900, so ${many ? `${cells.length.toLocaleString('en-US')} formulas that read dates give other values here` : 'a formula that reads a date gives another value here'} than in Excel: ` +
    `${some.join(', ')}${more ? `, and ${more.toLocaleString('en-US')} more` : ''}. ${many ? "Their values from Excel are" : 'Its value from Excel is'} kept in the file while nothing ${many ? 'they read' : 'it reads'} changes.`];
}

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
  /** The value isn't an error here: it is another than the file's because what it reads is one (=IFERROR(A1,0) gives 0 where Excel had A1's number). */
  over?: true;
}

/** Something kept for formula cells: by the cell each formula was read in, so it stays when only the formatting changes. */
function byFormula<T>(): { get(c: Cell): T | undefined; has(c: Cell): boolean; set(c: Cell, v: T): void } {
  const map = new WeakMap<Cell, T>();
  return { get: (c) => map.get(firstCell(c)), has: (c) => map.has(firstCell(c)), set: (c, v) => { map.set(firstCell(c), v); } };
}

/** Kept values by the cell they belong to: one with another formula or value is a new one, and has none. */
const kept = byFormula<Kept>();
/** The array formulas' cells with values kept for the other cells of their blocks, where they were when the file was read, with those cells. */
const blocksRead = new WeakMap<Workbook, { sheet: Sheet; key: number; cells: number[] }[]>();
/** For formulas whose references can't be read here: every cell's input when the file was read. */
const bookSigs = new WeakMap<Workbook, number>();
/** The formula cells that gave an error here when their file was opened: what reads one of them counts it as it was. */
const errorsRead = byFormula<true>();

/**
 * How many rows and columns the file says a dynamic array formula's cell fills, for a formula this program can't work
 * out (which fills none here): what A1# stands for then.
 */
const fileSpills = byFormula<{ rows: number; cols: number }>();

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

/** One number for a block of cells on a sheet and what it holds (whole numbers mixed in as they are: a formula over 5,000 sheets has as many blocks). */
function hashBlock(sheet: number, r1: number, c1: number, r2: number, c2: number, got: number): number {
  let h = 0x811c9dc5;
  for (const n of [sheet, r1, c1, r2, c2, got]) { h = Math.imul(h ^ n, 0x01000193); h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; }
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

/** The most blocks and cells gone through in one save, or one reading, to find the array formulas with nothing in their way. */
const MAX_BLOCK_STEPS = 20_000_000;

/**
 * The block a legacy array formula fills, while nothing is in its way there (a typed value, a
 * structure, another formula or array, another legacy array's block, a merged block, a table,
 * where Excel allows no array formula of more than one cell) and it ends on the sheet; else null.
 * `others` are the blocks of the sheet's other legacy array formulas that fill none here
 * (legacyBlocks). `steps`: how many more blocks and cells may be gone through; null once none are left.
 */
function freeBlock(s: Sheet, key: number, size: { rows: number; cols: number }, others: Blocks, steps: { left: number }): Range | null {
  const r0 = rowOf(key), c0 = colOf(key);
  if (r0 + size.rows > MAX_ROWS || c0 + size.cols > MAX_COLS) return null;
  const R: Range = { r1: r0, c1: c0, r2: r0 + size.rows - 1, c2: c0 + size.cols - 1 };
  // (a damaged file can hold many thousands of blocks, each with something in the way of its last cell)
  steps.left -= Math.min(size.rows * size.cols, s.cells.size + s.formulas.size + s.spillOwner.size) + (s.merges.length + s.tables.length) / 50;
  if (steps.left < 0) return null;
  if (s.merges.some((m) => rangesOverlap(m, R))) return null;
  if (s.tables.some((t) => rangesOverlap(t.range, R))) return null;
  if (others.overlaps(key, R, steps)) return null;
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
 * Blocks by their first row, each with the lowest row reached by it or one before: only those near a block's rows are looked
 * at, so that a sheet of very many array formulas is gone through whole (one by one for each of them, they would use up
 * `steps`, and the rest would be saved as formulas of one cell).
 */
class Blocks {
  private readonly list: { key: number; R: Range }[];
  private readonly reach: number[] = [];
  constructor(list: { key: number; R: Range }[]) {
    this.list = [...list].sort((a, b) => a.R.r1 - b.R.r1);
    for (const { R } of this.list) this.reach.push(Math.max(R.r2, this.reach[this.reach.length - 1] ?? 0));
  }
  /** Does a block other than the one at `key` overlap R? */
  overlaps(key: number, R: Range, steps: { left: number }): boolean {
    let lo = 0, hi = this.list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.list[mid].R.r1 <= R.r2) lo = mid + 1; else hi = mid; }
    for (let i = lo - 1; i >= 0 && this.reach[i] >= R.r1; i--) {
      steps.left -= 0.02;
      if (this.list[i].key !== key && rangesOverlap(this.list[i].R, R)) return true;
    }
    return false;
  }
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
  const bySheet = new Map<Sheet, { others: Blocks; got: Map<number, Range | null> }>();
  const steps = { left: MAX_BLOCK_STEPS };
  return (s, k) => {
    const c = s.cells.get(k), a = blockSize(s, k, c);
    if (!a || a.rows * a.cols === 1 || !c?.input?.startsWith('=') || s.spills.has(k)) return null;
    let on = bySheet.get(s);
    if (!on) bySheet.set(s, (on = { others: new Blocks(legacyBlocks(s)), got: new Map() }));
    let R = on.got.get(k);
    if (R === undefined) on.got.set(k, (R = freeBlock(s, k, a, on.others, steps)));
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

/**
 * The other cells of a legacy array formula's block whose values in the file differ from the errors worked out here.
 * `steps`: how many more cells may be gone through; undefined once none are left.
 */
function blockValues(s: Sheet, k: number, size: { rows: number; cols: number }, list: Map<number, FileValue>, steps: { left: number }): Kept['block'] {
  if (steps.left < 0) return undefined;
  steps.left -= Math.min(size.rows * size.cols, list.size);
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
  // (blocks over one another in a damaged file would each keep the same values: a kept one counts for more, for its memory)
  steps.left -= 10 * out.length;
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
  /** The formula, when a SUMIF's or AVERAGEIF's cells are known only by what a name in it stands for. */
  sums?: Node;
}

/** Whether a SUMIF or AVERAGEIF in a formula has a third argument, whose cells go on past those written. */
function addsMore(toks: Token[]): boolean {
  /** The brackets open: for a SUMIF's or AVERAGEIF's, its commas so far. */
  const open: { sum: boolean; commas: number }[] = [];
  let sum = false;
  for (const t of toks) {
    // (an array constant's commas, {1,2}, are its own)
    if (t.t === '(' || t.t === '{') open.push({ sum: sum && t.t === '(', commas: 0 });
    else if (t.t === ')' || t.t === '}') open.pop();
    else if (t.t === ',') { const on = open[open.length - 1]; if (on && ++on.commas === 2 && on.sum) return true; }
    if (t.t !== 'ws') sum = t.t === 'fn' && (t.v === 'SUMIF' || t.v === 'AVERAGEIF');
  }
  return false;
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
  // (SUMIF(A1:A10,">0",B1) adds B1:B10)
  if (words.has('sumif') || words.has('averageif')) {
    try {
      const tree = parseFormula(text.startsWith('=') ? text.slice(1) : text), more = sumsOf(tree, () => undefined);
      // (a name for either: what it stands for is asked where the names are known, NameReader.reads)
      if (!more) return { refs, words, sums: tree };
      pushAll(refs, more);
    } catch { if (addsMore(toks)) return null; /* (not a formula that can be read here: neither is what it adds) */ }
  }
  return { refs, words };
}

/** The cells the SUMIFs and AVERAGEIFs of a formula add up; null when they aren't all told by what is written and what `named` gives. */
function sumsOf(tree: Node, named: (name: string) => RefToken | undefined): RefToken[] | null {
  const from: RefToken[] = [];
  let unsized = false;
  const sized = sumRangesIn(tree, named, (criteria, sum, there) => {
    const some = sumRangesFrom(criteria, sum, there);
    if (some) pushAll(from, some); else unsized = true;
  });
  return unsized ? null : [...from, ...sized];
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
  /** The same of names used by a sheet's own name, whose references that name no sheet are on that sheet too. */
  private gotOwn = new Map<Sheet, Map<DefinedName, (Reads | null | undefined)[]>>();
  /** The names' formulas as read by `block` (null: not a formula). */
  private trees = new Map<DefinedName, Node | null>();
  private ids = 0;
  /** How many readings `got` keeps. */
  private readings = 0;

  constructor(private book: Workbook) {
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

  private named(n: DefinedName, home: Sheet, depth: number, by?: Sheet): Reads | null {
    // (a sheet with no names of its own reads every name as the others like it do)
    const scope = this.byName.has(home) ? home : undefined, own = n.sheet ?? by;
    let on = own ? this.gotOwn.get(own) : this.got.get(scope);
    // (past the limit a name counts as one whose references can't be read here, as one with too many does)
    if (this.readings >= MAX_NAME_READS && on?.get(n)?.[depth] === undefined) return null;
    if (!on) { on = new Map(); if (own) this.gotOwn.set(own, on); else this.got.set(scope, on); }
    let list = on.get(n);
    if (!list) on.set(n, (list = []));
    let r = list[depth];
    if (r === undefined) {
      this.readings++;
      let words = this.words.get(n);
      if (words === undefined) this.words.set(n, (words = isRelativeName(n) ? null : wordsOf(n.formula)));
      list[depth] = r = words && this.reads(home, words, depth, own);
    }
    return r;
  }

  /** The name a word of a formula on `home` stands for (in small letters). */
  private find(low: string, home: Sheet): DefinedName | undefined {
    const { sheet, name } = nameParts(low), on = sheet === undefined ? undefined : this.book.sheetNamed(sheet);
    return sheet !== undefined ? on && (this.byName.get(on)?.get(name) ?? this.byName.get(undefined)?.get(name)) : this.byName.get(home)?.get(low) ?? this.byName.get(undefined)?.get(low);
  }

  /** The block of cells a name used on `home` stands for, through other names too (as Workbook.nameReference); undefined when it is no one block. */
  private block(name: string, home: Sheet): RefToken | undefined {
    let on = home;
    for (let depth = 0; depth < 4; depth++) {
      const n = this.find(name.toLowerCase(), on);
      if (!n || isRelativeName(n)) return undefined;
      on = n.sheet ?? on;
      let tree = this.trees.get(n);
      if (tree === undefined) {
        try { tree = parseFormula(n.formula.startsWith('=') ? n.formula.slice(1) : n.formula); } catch { tree = null; }
        this.trees.set(n, tree);
      }
      if (tree?.t === 'ref') return tree.v.sheet === undefined && on !== home ? { ...tree.v, sheet: on.name } : tree.v;
      if (tree?.t !== 'name') return undefined;
      name = tree.v;
    }
    return undefined;
  }

  /** What a formula on `home` reads, or null when it can't be read here. */
  read(home: Sheet, text: string): Reads | null {
    const words = wordsOf(text);
    return words && this.reads(home, words, 0);
  }

  /** `own`: the sheet of a sheet's own name, which its references that name none are on, and those of the workbook's names it uses, whichever sheet uses it. */
  private reads(home: Sheet, { refs: typed, words, sums }: Words, depth: number, own?: Sheet): Reads | null {
    const more = sums ? sumsOf(sums, (name) => this.block(name, home)) : [];
    if (!more) return null;
    const written = more.length ? [...typed, ...more] : typed;
    const refs = own === undefined ? written : written.map((r) => (r.sheet === undefined ? { ...r, sheet: own.name } : r));
    const out: Reads = { refs, names: new Map(), used: 0, count: refs.length + 1, id: ++this.ids, onSheet: refs.some((r) => !r.sheet) };
    for (const [low, times] of words) {
      // (the formula's sheet's own name wins over the workbook's, as when it is worked out)
      // (Data!Loc: that sheet's own, or the workbook's where it has none: Workbook.nameFor)
      const n = this.find(low, home);
      out.used = (out.used + Math.imul(n ? this.sigOf(n) : hash(`no|${low}`), times)) >>> 0;
      if (!n) continue;
      // (a sheet's own name uses the names of its sheet)
      const more = depth < 4 ? this.named(n, n.sheet ?? home, depth + 1, own) : null;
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

/** A sheet with values in fewer columns than this has its blocks added up each time, which costs less than keeping them. */
const FEW_COLUMNS = 8;

/** The most blocks a Reader keeps what it found in (the rest are added up again each time they are read). */
const MAX_RANGES = 200_000;
/** The most sheets listed in all for the 3-D references of the formulas (sheetsOf): past them each is looked up again. */
const MAX_LISTED = 2_000_000;

/**
 * The most sheets' blocks of 3-D references added up when a file is opened, a block that several formulas read counting once. A
 * formula that needs more of them counts as one whose references can't be read here: its value is kept while no cell of the workbook changes.
 */
const MAX_SPANNED = 1_000_000;

/** What the cells a formula reads hold now, as one number; and the formula cells with kept values among them. */
class Reader {
  private ranges = new Map<string, number>();
  /** Each sheet's values by column: the rows holding one and the running sums of their numbers (so a range's is two lookups a column, however many ranges are read). */
  private index = new Map<Sheet, Map<number, { rows: number[]; pre: number[] }>>();
  /** What each name's references hold, by readsKey. */
  private named = new Map<string, number | null>();
  /** What each 3-D reference's block holds over all its sheets, by its sheet part and cells. */
  private spans = new Map<string, number>();
  /** The sheets each sheet part names. */
  private sheetLists = new Map<string, Sheet[]>();
  private listed = 0;
  /** How many sheets' blocks `spans` was added up from. */
  private spanned = 0;
  /** `most`: how many of them it adds up. */
  constructor(private book: Workbook, private most = Infinity) {}

  /** What everything a formula reads holds, its names' references counted as many times as they are used; null when it needs more sheets' blocks added up than there may be. */
  all(s: Sheet, r: Reads): number | null {
    let h = this.sig(s, r.refs);
    if (h === null) return null;
    for (const [n, times] of r.names) {
      const key = readsKey(s, n);
      let got = this.named.get(key);
      if (got === undefined) this.named.set(key, (got = this.all(s, n)));
      if (got === null) return null;
      h = (h + Math.imul(got, times)) >>> 0;
    }
    return h;
  }

  private columns(sheet: Sheet): Map<number, { rows: number[]; pre: number[] }> {
    let cols = this.index.get(sheet);
    if (cols) return cols;
    const by = new Map<number, [number, number][]>();
    // (a date of a workbook counting from 1904 by its number in the file: another once its format says it is none)
    const filed = (k: number, v: Value): Value => (this.book.date1904 && typeof v === 'number' && holdsDate(sheet.styleAt(rowOf(k), colOf(k))?.numFmt, v) ? v - DAYS_1900_TO_1904 : v);
    for (const [k, held] of sheet.values) {
      const v = filed(k, held);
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

  /** What the cells of a formula's own references hold; with `keptIn`, only gives it each block they name. */
  sig(s: Sheet, refs: RefToken[], keptIn?: (s: Sheet, r1: number, c1: number, r2: number, c2: number) => void): number | null {
    let h = 0;
    for (const r of refs) {
      const sheets = r.sheet ? this.sheetsOf(r.sheet) : [s];
      if (!sheets.length) { h = (h + hash(`missing ${r.sheet}`)) >>> 0; continue; }
      // (a block over many sheets that many formulas read is added up once)
      const b = r.b ?? r.a, span = sheets.length > 1 && !keptIn ? `${r.a.row}|${r.a.col}|${b.row}|${b.col}|${r.kind}|${r.spill ? 1 : 0}|${r.sheet}` : null;
      let got = span === null ? undefined : this.spans.get(span);
      if (got === undefined) {
        got = 0;
        if (span !== null) {
          if (this.spanned >= this.most) return null;
          this.spanned += sheets.length;
        }
        for (const sheet of sheets) got = (got + this.one(sheet, r, keptIn)) >>> 0;
        if (span !== null && this.spans.size < MAX_RANGES) this.spans.set(span, got);
      }
      h = (h + got) >>> 0;
    }
    return h;
  }

  /** The sheets a reference's sheet part names: one, or each of a 3-D reference's ('Jan:Mar'!B2) from first to last. */
  private sheetsOf(name: string): Sheet[] {
    // (each found once: thousands of formulas can name the same thousands of sheets)
    let got = this.sheetLists.get(name);
    if (!got) {
      const one = this.book.sheetNamed(name);
      got = one ? [one] : this.book.sheetsSpanned(name);
      // (while they take little memory: a file can name thousands of sheets in each of thousands of ways)
      if ((this.listed += got.length + 1) <= MAX_LISTED) this.sheetLists.set(name, got);
    }
    return got;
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
    // (only the blocks are asked for)
    if (keptIn) { keptIn(sheet, r1, c1, r2, c2); return 0; }
    let got = 0;
    if (sheet.values.size) {
      if (this.columns(sheet).size < FEW_COLUMNS) got = this.sum(sheet, r1, c1, r2, c2);
      else {
        // (no more blocks kept than MAX_RANGES, as a 3-D reference reads each sheet it spans: many such formulas over
        // many sheets would fill the memory)
        const id = `${sheet.uid}|${r1}|${c1}|${r2}|${c2}`, had = this.ranges.get(id);
        got = had ?? this.sum(sheet, r1, c1, r2, c2);
        if (had === undefined && this.ranges.size < MAX_RANGES) this.ranges.set(id, got);
      }
    }
    return hashBlock(sheet.uid, r1, c1, r2, c2, got);
  }
}

/**
 * After a file is read and worked out: keep the file's value for each formula that gives an
 * error here but had another value in the file. `values` are the formula cells' values in the
 * file, with those of the other cells legacy array formulas fill. `dates`: the cells whose dates are held
 * here by another number than in the file (a workbook counting from 1904); the formulas that give another
 * value here because they read one as a plain number (=A1=43000) keep the file's value too, and are given back.
 */
export function keepFileValues(book: Workbook, values: Map<Sheet, Map<number, FileValue>>, dates?: Map<Sheet, Set<number>>): { sheet: Sheet; key: number }[] {
  const reader = new Reader(book, MAX_SPANNED), names = new NameReader(book), withBlocks: { sheet: Sheet; key: number; cells: number[] }[] = [];
  const steps = { left: MAX_BLOCK_STEPS };
  let unreadable = false;
  for (const [s, list] of values) {
    for (const [k, fv] of list) {
      const cell = s.cells.get(k);
      const now = s.values.get(k);
      if (!cell?.input?.startsWith('=') || !isError(now)) continue;
      const value = valueOf(fv);
      const size = blockSize(s, k, cell);
      const block = size && size.rows * size.cols > 1 ? blockValues(s, k, size, list, steps) : undefined;
      if (!differs(value, now) && !block) continue;
      const reads = names.read(s, cell.input), sum = reads && reader.all(s, reads);
      const sig = reads && sum !== null ? (sum + reads.used) >>> 0 : null;
      if (sig === null) unreadable = true;
      kept.set(cell, { value, sig, ...(block ? { block } : {}) });
      if (block) withBlocks.push({ sheet: s, key: k, cells: keptBlockCells(s, k) });
    }
  }
  blocksRead.set(book, withBlocks);
  if (unreadable) bookSigs.set(book, inputsSig(book));
  keepOver(book, values, reader, names);
  const byDate = dates ? keepOver(book, values, reader, names, dates) : [];
  for (const s of book.sheets) for (const [k, v] of s.values) {
    const cell = isError(v) ? s.cells.get(k) : undefined;
    if (cell) errorsRead.set(cell, true);
  }
  return byDate;
}

/** The most rounds, and steps through blocks of cells, for finding the formulas whose values follow from an error only this program gives. */
const MAX_OVER_ROUNDS = 50;
const MAX_OVER_STEPS = 5_000_000;

/** Whether a value worked out here is another than the file's, past the last digits two programs may differ in. */
function otherValue(now: Value | undefined, was: Value): boolean {
  if (now === undefined || now === null || isError(now) || isError(was)) return isError(was) && now !== undefined && now !== null && !isError(now);
  if (typeof now === 'number' && typeof was === 'number') return Math.abs(now - was) > 1e-9 * Math.max(Math.abs(now), Math.abs(was));
  return now !== was;
}

/** A formula without its text ("Now (local)"), its sheets' names in quotes and its table columns' names. */
const unquoted = (formula: string): string => (/["'[]/.test(formula) ? formulaParts(formula).filter((_, i) => !(i % 2)).join('""') : formula);
/** Whether a formula calls a function that gives another value each day (not one that only says its name in a text). */
const isVolatile = (formula: string): boolean => VOLATILE.test(formula) && VOLATILE.test(unquoted(formula));

/** The words of a formula, a name among them, each with the bracket after it that says a function is meant. */
const FORMULA_WORDS = /[\p{L}_\\][\p{L}\p{N}_.\\?]*\(?/gu;

/** Whether a formula says one of these names, whole. */
const saysOne = (formula: string, names: ReadonlySet<string>): boolean => names.size > 0 && (formula.toLowerCase().match(FORMULA_WORDS) ?? []).some((w) => names.has(w));

/** The names whose formula gives another value on another day, itself or through another such name, in small letters. */
function namesOfToday(book: Workbook): Set<string> {
  const out = new Set<string>();
  let rest = book.names;
  for (let round = 0; round < MAX_OVER_ROUNDS; round++) {
    const next = rest.filter((n) => { if (!isVolatile(n.formula) && !saysOne(unquoted(n.formula), out)) return true; out.add(nameParts(n.name).name.toLowerCase()); return false; });
    if (next.length === rest.length) break;
    rest = next;
  }
  return out;
}

/**
 * The formulas that give a value here, but another than Excel's because a cell they read is an error only here
 * (=IFERROR(A1,0), =ISERROR(A1), =COUNT(A1:A9) over a formula this program can't work out): the file's values are kept for them too, and for
 * those that read them.
 */
function keepOver(book: Workbook, values: Map<Sheet, Map<number, FileValue>>, reader: Reader, names: NameReader, dates?: Map<Sheet, Set<number>>): { sheet: Sheet; key: number }[] {
  const found: { sheet: Sheet; key: number }[] = [];
  // the cells with a kept value so far, by sheet and column (and those that give another value each day)
  type Cells = Map<Sheet, Map<number, Set<number>>>;
  const at: Cells = new Map(), daily: Cells = new Map();
  const add = (s: Sheet, k: number, at: Cells) => {
    let cols = at.get(s);
    if (!cols) at.set(s, (cols = new Map()));
    const rows = cols.get(colOf(k));
    if (rows) rows.add(rowOf(k)); else cols.set(colOf(k), new Set([rowOf(k)]));
  };
  for (const [s, list] of values) for (const k of list.keys()) { const c = s.cells.get(k); if (c && kept.has(c)) { add(s, k, at); for (const x of keptBlockCells(s, k)) add(s, x, at); } }
  /** Is this value of a cell a date, whose number here is not the file's? */
  const isDate = (s: Sheet, k: number, value: Value) => typeof value === 'number' && holdsDate(s.styleAt(rowOf(k), colOf(k))?.numFmt, value);
  const dailyNames = dates ? namesOfToday(book) : new Set<string>();
  const isDaily = (input: string) => isVolatile(input) || saysOne(unquoted(input), dailyNames);
  // (the formulas shown as dates, whose values are not the file's numbers, unless they follow from today's date)
  let dated: { s: Sheet; k: number; reads: Reads | null }[] = [];
  if (dates) {
    for (const [s, keys] of dates) for (const k of keys) add(s, k, at);
    for (const [s, list] of values) for (const [k, fv] of list) {
      const input = s.cells.get(k)?.input;
      if (!input?.startsWith('=')) continue;
      if (isDaily(input)) add(s, k, daily); else if (isDate(s, k, valueOf(fv))) dated.push({ s, k, reads: null });
    }
  }
  if (!at.size && !dated.length) return found;
  let steps = MAX_OVER_STEPS;
  const holds = (at: Cells, s: Sheet, r1: number, c1: number, r2: number, c2: number): boolean => {
    const cols = at.get(s);
    steps--;
    if (!cols) return false;
    for (const [c, rows] of cols) {
      steps--;
      if (c < c1 || c > c2) continue;
      // (cell by cell through the block, or through the column's kept values, whichever is fewer)
      if (r2 - r1 < rows.size) { for (let r = r1; r <= r2; r++) { steps--; if (rows.has(r)) return true; } } else for (const r of rows) { steps--; if (r >= r1 && r <= r2) return true; }
    }
    return false;
  };
  const readsOf = (at: Cells, s: Sheet, r: Reads, seen: Set<Reads>): boolean => {
    let found = false;
    reader.sig(s, r.refs, (on, r1, c1, r2, c2) => { if (!found && steps > 0) found = holds(at, on, r1, c1, r2, c2); });
    for (const n of r.names.keys()) if (!found && !seen.has(n)) { seen.add(n); found = readsOf(at, s, n, seen); } // bounded: a name's reads are held four deep (NameReader), each looked at once
    return found;
  };
  let left: { s: Sheet; k: number; cell: Cell; value: Value; reads: Reads }[] = [];
  for (const [s, list] of values) for (const [k, fv] of list) {
    const cell = s.cells.get(k), value = valueOf(fv);
    if (!cell?.input?.startsWith('=') || kept.has(cell) || cell.array || s.spills.has(k) || !otherValue(s.values.get(k), value)) continue;
    // (a formula of today's date gives another value on another day)
    if (dates && isDaily(cell.input)) continue;
    const reads = names.read(s, cell.input);
    if (reads) left.push({ s, k, cell, value, reads });
  }
  // (nor one that reads such a formula, itself or through others)
  if (daily.size) {
    for (const x of dated) x.reads = names.read(x.s, x.s.cells.get(x.k)!.input!);
    for (let round = 0; round < MAX_OVER_ROUNDS && steps > 0; round++) {
      const follows = (x: { s: Sheet; k: number; reads: Reads | null }) => { if (!x.reads || !readsOf(daily, x.s, x.reads, new Set())) return false; add(x.s, x.k, daily); return true; };
      const rest = left.filter((x) => !follows(x)), restDated = dated.filter((x) => !follows(x));
      if (rest.length === left.length && restDated.length === dated.length) break;
      left = rest.reverse();
      dated = restDated.reverse();
    }
  }
  for (const x of dated) add(x.s, x.k, at);
  // (one found counts for those after it at once, so a chain down or across a sheet takes one round; every other round goes backward)
  for (let round = 0; round < MAX_OVER_ROUNDS && left.length && steps > 0; round++) {
    const rest: typeof left = [];
    for (const x of left) {
      if (steps <= 0) return found;
      if (!readsOf(at, x.s, x.reads, new Set())) { rest.push(x); continue; }
      const sum = reader.all(x.s, x.reads);
      if (sum === null) continue;
      kept.set(x.cell, { value: x.value, sig: (sum + x.reads.used) >>> 0, over: true });
      found.push({ sheet: x.s, key: x.k });
      add(x.s, x.k, at);
    }
    if (rest.length === left.length) break;
    left = rest.reverse();
  }
  return found;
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
  const reader = new Reader(book), names = new NameReader(book);
  let bookSig: number | undefined;
  // the cells with kept values and the other formula cells, by sheet and column (a kept value read through them stays
  // only while those that have one do: a formula between with no kept value of its own passes it on)
  let formulaCols: Map<Sheet, FormulaCol[]> | null = null;
  // (and the other cells of the array formulas' blocks with kept values, by the cell of their formula: what reads one of them reads it)
  const anchors = new Map<Sheet, Map<number, number>>();
  /** Whether an array formula whose block has kept values still fills that block, in Excel: nothing was put in its way. */
  const fills = (s: Sheet, k: number): boolean => {
    const c = s.cells.get(k);
    return !!c && !!kept.get(c)?.block && (s.spills.has(k) || !!blocks(s, k));
  };
  /** The cells of the blocks whose array formula was deleted, replaced or put in the way of since the file was read: what read one of them is out of date. */
  const emptied = new Map<Sheet, Set<number>>();
  const columnsOf = (sheet: Sheet): FormulaCol[] => {
    if (!formulaCols) {
      formulaCols = new Map();
      for (const { sheet: s, key, cells } of blocksRead.get(book) ?? []) if (!fills(s, key)) {
        const gone = emptied.get(s) ?? new Set<number>();
        emptied.set(s, gone);
        for (const k of [key, ...cells]) gone.add(k);
      }
      for (const s of book.sheets) {
        const by = new Map<number, number[]>(), of = new Map<number, number>();
        const add = (k: number) => { const rows = by.get(colOf(k)); if (rows) rows.push(rowOf(k)); else by.set(colOf(k), [rowOf(k)]); };
        for (const [k, c] of s.cells) {
          if (!kept.has(c) && !c.input?.startsWith('=')) continue;
          add(k);
          for (const x of keptBlockCells(s, k)) if (!of.has(x) && !s.cells.get(x)?.input) { of.set(x, k); add(x); }
        }
        for (const x of emptied.get(s) ?? []) add(x);
        anchors.set(s, of);
        formulaCols.set(s, [...by].sort((a, b) => a[0] - b[0]).map(([col, rows]) => {
          rows.sort((a, b) => a - b);
          return { col, rows, next: rows.map((_, i) => i).concat(rows.length) };
        }));
      }
    }
    return formulaCols.get(sheet) ?? [];
  };
  /** What was looked through, formula cells and names (by readsKey): whether every kept value it reads, through any others, is as it was (its own too). */
  const done = new Map<Cell | string, boolean>();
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
        if (--steps < 0) return;
        for (let at = notKnown(on, firstAt(on.rows.length, (x) => on.rows[x] >= r1)); at < on.rows.length && on.rows[at] <= r2; at = notKnown(on, at + 1)) {
          steps--;
          yield { sheet, on, at };
        }
      }
    }
  }
  /** What a formula or name reads: its blocks of cells, and the names it uses. */
  interface Look { blocks: Block[]; names: Reads[] }
  const looks = (sheet: Sheet, r: Reads): Look => {
    const blocks: Block[] = [];
    reader.sig(sheet, r.refs, (on, r1, c1, r2, c2) => blocks.push({ sheet: on, r1, c1, r2, c2 }));
    return { blocks, names: [...r.names.keys()] };
  };
  /**
   * What a formula reads (nothing for one that can't be read here, as INDIRECT's, which is not looked through); null for
   * a kept value whose own cells changed.
   */
  const readBy = (s: Sheet, cell: Cell, k: number): Look | null => {
    const entry = kept.get(cell), none: Look = { blocks: [], names: [] };
    if (entry?.block && !fills(s, k)) return null;
    if (entry?.sig === null) {
      bookSig ??= inputsSig(book);
      return bookSig === bookSigs.get(book) ? none : null;
    }
    // (an error that wasn't there when the file was opened, or whose formula was rewritten since, a sheet of its span
    // deleted: the value it had in the file is not known any more, so what read that is out of date)
    if (!entry && !errorsRead.has(cell) && cell.input?.startsWith('=') && isError(s.values.get(k))) return null;
    const reads = entry || cell.input?.startsWith('=') ? names.read(s, cell.input ?? '') : null;
    if (entry && (!reads || (((reader.all(s, reads) ?? 0) + reads.used) >>> 0) !== entry.sig)) return null;
    return reads ? looks(s, reads) : none;
  };
  /** The names and formula cells to look through for what one reads, a name as itself: any number of formulas using it look through it once. */
  function* inside(sheet: Sheet, look: Look): Generator<{ sheet: Sheet; on: FormulaCol; at: number } | { sheet: Sheet; name: Reads }, void> {
    for (const name of look.names) { steps--; yield { sheet, name }; }
    yield* cellsIn(look.blocks);
  }
  /**
   * Whether a cell's kept value, and the kept values among what it reads (through formulas with none of their own),
   * are as they were. The formulas and names being looked through are held in a list, not in calls inside calls: a chain of
   * thousands of formulas each reading the next doesn't run out of stack. Past MAX_STEPS or MAX_OPEN_BLOCKS the
   * value counts as changed (Excel works it out again on opening).
   */
  const valid = (s: Sheet, k: number): boolean => {
    const first = s.cells.get(k);
    if (!first || !kept.has(first)) return true;
    const had = done.get(first);
    if (had !== undefined) return had;
    // (nothing more is looked through, so every value left counts as changed)
    if (steps < 0) return false;
    /** The formulas and names being looked through, each read by the one before it. `low`: the first of them it reads again, in a loop. */
    const open: { node: Cell | string; on?: FormulaCol; at: number; inside: ReturnType<typeof inside>; blocks: number; low: number; loops: number }[] = [];
    const depth = new Map<Cell | string, number>();
    /** Formulas looked through that read one still open: as they were only if that one is. */
    const loops: { node: Cell | string; on?: FormulaCol; at: number }[] = [];
    let blocks = 0;
    // (one that changed changes every one of those open, as each reads the next, and those that read one of them)
    const changed = (): false => {
      for (const o of open) done.set(o.node, false);
      for (const o of loops) done.set(o.node, false);
      return false;
    };
    const begin = (sheet: Sheet, node: Cell | string, read: Look | null, on?: FormulaCol, at = 0): boolean => {
      const n = read ? read.blocks.length + read.names.length : 0;
      blocks += n;
      depth.set(node, open.length);
      open.push({ node, on, at, inside: inside(sheet, read ?? { blocks: [], names: [] }), blocks: n, low: open.length, loops: loops.length });
      return !!read && blocks <= MAX_OPEN_BLOCKS;
    };
    const known = (o: { node: Cell | string; on?: FormulaCol; at: number }) => {
      done.set(o.node, true);
      depth.delete(o.node);
      if (o.on) o.on.next[o.at] = o.at + 1;
    };
    if (!begin(s, first, readBy(s, first, k))) return changed();
    while (open.length) {
      const top = open[open.length - 1];
      const got = top.inside.next();
      if (steps < 0) return changed();
      if (!got.done) {
        const x = got.value, { sheet } = x;
        const here = 'name' in x ? 0 : keyOf(x.on.rows[x.at], x.on.col);
        if (!('name' in x) && emptied.get(sheet)?.has(here)) return changed();
        const key = anchors.get(sheet)?.get(here) ?? here;
        const node = 'name' in x ? readsKey(sheet, x.name) : sheet.cells.get(key)!;
        const was = done.get(node), loop = depth.get(node);
        if (was === false) return changed();
        if (was) { if ('on' in x) x.on.next[x.at] = x.at + 1; continue; }
        if (loop !== undefined) top.low = Math.min(top.low, loop);
        else if ('name' in x ? !begin(sheet, readsKey(sheet, x.name), looks(sheet, x.name)) : !begin(sheet, node as Cell, readBy(sheet, node as Cell, key), x.on, x.at)) return changed();
        continue;
      }
      open.pop();
      blocks -= top.blocks;
      if (top.low < open.length) {
        // (it reads one still open)
        open[open.length - 1].low = Math.min(open[open.length - 1].low, top.low);
        depth.set(top.node, top.low);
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
    const cell = s.cells.get(k);
    const entry = cell ? kept.get(cell) : undefined;
    if (now !== undefined && !isError(now) && !entry?.over) return undefined;
    if (entry) return valid(s, k) ? entry.value : undefined;
    // a cell its array formula fills (while nothing has been typed there)
    const m = cell?.input ? undefined : memberOf(s, k);
    if (!m || !isError(s.values.get(m[0])) || !valid(s, m[0])) return undefined;
    // (a cell with no value here is one of a block that holds no array here: kept while nothing is in the block's way)
    if (now === undefined && !blocks(s, m[0])) return undefined;
    return m[1];
  };
}
