// Data validation, as in Excel (Data > Data Validation): a rule on some cells saying what may be
// typed in them (a number within limits, a date, a length of text, one of a list, or anything a
// formula allows), with a message shown when one of the cells is selected and an alert when
// something else is typed. A list rule gives the cells a drop-down to pick from.
//
// The rule is kept as Excel's dialog shows it: the limits as typed ("10", "=B1", "2026-01-31"),
// and a list as its items ("Pd(OAc)2,PdCl2") or a reference to cells holding them ("=$H$2:$H$9").

import type { Sheet } from './workbook';
import { Range, MAX_COLS, MAX_ROWS, colIndex, colOf, rowOf, inRange, normRange, parseCellRef, rangeName } from './refs';
import { Value, isError, readTyped, sigFigs15, toText } from './values';
import { extent, type Arg } from './args';
import { formatValue } from './numfmt';
import { nameParts, shiftFormula, tokenize } from './formula';
import { dateSerial, daysInMonth, monthOf } from './dates';

export type ValidationKind = 'any' | 'whole' | 'decimal' | 'list' | 'date' | 'time' | 'length' | 'custom';
export type ValidationOp = 'between' | 'notBetween' | 'equal' | 'notEqual' | 'greaterThan' | 'lessThan' | 'greaterThanOrEqual' | 'lessThanOrEqual';
export type AlertStyle = 'stop' | 'warning' | 'information';

export interface Validation {
  id: number;
  /** The cells the rule is on. Formulas in it are written for the first cell of the first range. */
  ranges: Range[];
  kind: ValidationKind;
  /** How the value compares with the limits (between, when unset). */
  op?: ValidationOp;
  /** The first limit, the list, or the formula, as typed in the dialog. */
  value1?: string;
  /** The second limit (between and not between). */
  value2?: string;
  /**
   * Excel's "Ignore blank" turned off (on unless this is set): empty cells don't pass, and a
   * limit that is an empty cell counts as 0 instead of letting every value through.
   */
  noBlank?: boolean;
  /** A list rule without the drop-down in its cells. */
  noDropDown?: boolean;
  /** The message shown beside a selected cell. */
  promptTitle?: string;
  prompt?: string;
  /** Keep the message without showing it (Excel's "Show input message" turned off). */
  hidePrompt?: boolean;
  /** The alert when something else is typed. */
  alertStyle?: AlertStyle;
  alertTitle?: string;
  alert?: string;
  /** Let anything be typed without an alert (the rule still circles what breaks it). */
  noAlert?: boolean;
}

let nextId = 1;
export function newValidation(ranges: Range[], rule: Omit<Validation, 'id' | 'ranges'>): Validation {
  return { id: nextId++, ranges: ranges.map((r) => ({ ...r })), ...rule };
}
/** Ids read from a file are kept, so new rules don't reuse them. */
export function seenValidationId(id: number): void {
  // (a damaged file's 1e308 would leave every new rule with the same id)
  if (id >= nextId && Number.isSafeInteger(id + 1)) nextId = id + 1;
}

/**
 * A typed drop-down list's items: separated by commas, each trimmed. An item in double quotes may
 * hold commas ("Run 1, repeat"), with "" for a quote inside it. A quote is an ordinary character
 * anywhere else: inside an item (5" tube), never closed, or with more of the item after its close
 * ("Pd" black). Excel's own typed lists have no quotes (every comma separates); a list with an item
 * holding a comma goes to Excel on a hidden sheet, as a reference to its cells.
 */
export function typedListItems(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = text.length;
  while (i <= n) {
    while (i < n && (text[i] === ' ' || text[i] === '\t')) i++;
    let item: string | null = null;
    if (text[i] === '"') {
      // a quoted item: up to the quote that isn't doubled, then up to the next comma
      let j = i + 1, inner = '';
      for (; j < n; j++) {
        if (text[j] !== '"') { inner += text[j]; continue; }
        if (text[j + 1] === '"') { inner += '"'; j++; continue; }
        break;
      }
      // (only when the closing quote ends the item: "Pd" black is an item with quotes in it)
      const comma = j < n ? text.indexOf(',', j + 1) : -1;
      const end = comma < 0 ? n : comma;
      if (j < n && !text.slice(j + 1, end).trim()) {
        item = inner;
        i = end + 1;
      }
    }
    if (item === null) {
      const comma = text.indexOf(',', i);
      const end = comma < 0 ? n : comma;
      item = text.slice(i, end).trim();
      i = end + 1;
    }
    if (item !== '') out.push(item);
  }
  return out;
}

/**
 * An item as typed in a list: in quotes when it might not read back as itself otherwise (a comma
 * in it, spaces round it, a quote at its start, which with a later item's quote would read as
 * one item: "a and b", or an = at its start, which as the first item would make the list a formula).
 */
const typedItem = (x: string): string => {
  const plain = !x.includes(',') && x.trim() === x && !x.startsWith('"') && !x.startsWith('=');
  return plain ? x : `"${x.replace(/"/g, '""')}"`;
};

/** Items as a typed list (A, B, "Run 1, repeat"), read back by typedListItems. */
export function typedListText(items: readonly string[]): string {
  return items.map(typedItem).join(', ');
}

/**
 * A list typed in Excel (where every comma separates and a quote is an ordinary character), as it
 * is typed here: unchanged when it reads here as the same items, else each item quoted again (an
 * item wrapped in quotes, "x", or quotes round a comma, "Run 1, repeat", two items in Excel).
 */
export function fromExcelTypedList(text: string): string {
  const parts = text.split(',');
  const plain = parts.map((p) => p.trim()).filter((p) => p !== '');
  const here = typedListItems(text);
  // (an item starting with = must be quoted here, or the list would read back as a formula)
  if (here.length === plain.length && here.every((x, i) => x === plain[i]) && !text.trimStart().startsWith('=')) return text;
  return typedListText(plain);
}

/** A new id for a rule (one read from a file whose id another rule has). */
export function newValidationId(): number {
  return nextId++;
}

/** The rule on a cell (the first, if rules overlap, as Excel keeps only one per cell). */
export function validationAt(list: Validation[], row: number, col: number): Validation | undefined {
  return list.find((v) => v.ranges.some((r) => inRange(r, row, col)));
}

export const KIND_NAMES: Record<ValidationKind, string> = {
  any: 'Any value', whole: 'Whole number', decimal: 'Decimal', list: 'List', date: 'Date', time: 'Time', length: 'Text length', custom: 'Custom',
};

export const OP_NAMES: Record<ValidationOp, string> = {
  between: 'between', notBetween: 'not between', equal: 'equal to', notEqual: 'not equal to',
  greaterThan: 'greater than', lessThan: 'less than', greaterThanOrEqual: 'greater than or equal to', lessThanOrEqual: 'less than or equal to',
};

/** Does the rule compare with two limits? */
export const twoLimits = (v: Pick<Validation, 'op'>): boolean => (v.op ?? 'between') === 'between' || v.op === 'notBetween';

// ---------------------------------------------------------------- dates and times typed as limits

/** 2026-01-31, 1/31/2026 or 31 Jan 2026 as Excel's day number; null when it isn't a date. */
export function readDate(text: string): number | null {
  const s = text.trim();
  let y: number, m: number, d: number;
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) [m, d, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else {
    // a day and month with no year are this year's, as in Excel. The year is put in before the date is read: a browser
    // takes 2001, which has no Feb 29
    const bare = /^(?:[a-z]+\.?[\s-]*(\d{1,2})|(\d{1,2})[\s-]*[a-z]+\.?)$/i.exec(s), day = bare ? Number(bare[1] ?? bare[2]) : 0;
    const t = Date.parse(`${day >= 1 && day <= 31 ? `${s} ${new Date().getFullYear()}` : s} UTC`);
    if (!/[a-z]/i.test(s) || isNaN(t)) return null;
    const dt = new Date(t);
    [y, m, d] = [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
    // Feb 31, 2026 is read as March 3: neither the month nor the day typed. A second month's name is no date either
    const months = (s.match(/[a-z]+/gi) ?? []).map(monthOf).filter((x) => x);
    if (months.some((x) => x !== m)) return null;
    // the numbers typed, without a time of day: the day is one of them, or left out (Feb 2026 is its first day)
    const typed = (s.replace(/\d+:[\d:]*/g, ' ').match(/\d+/g) ?? []).map(Number), at = typed.indexOf(d);
    if (at >= 0) typed.splice(at, 1);
    else if (d !== 1 || typed.length !== 1 || typed[0] <= 31) return null;
    // (with no year it is this year's, as in Excel, where a browser says 2001)
    if (!typed.length) y = new Date().getFullYear();
  }
  // (Excel's dates start in 1900: an earlier year, 0050 say, is not a date)
  // a day the month doesn't have (2/31/2026) is not a date, rather than rolling into the next month
  if (y < 1900 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return dateSerial(y, m, d);
}

/** 13:30 or 1:30 PM as a fraction of a day; null when it isn't a time. */
export function readTime(text: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(text.trim());
  if (!m) return null;
  let h = Number(m[1]);
  if (Number(m[2]) > 59 || (m[3] !== undefined && Number(m[3]) > 59)) return null;
  if (m[4]) {
    // a 12-hour clock has hours up to 12 (25:00 AM is not a time); 0:30 AM is read as 12:30 AM, as it always was
    if (h > 12) return null;
    h = (h % 12) + (/pm/i.test(m[4]) ? 12 : 0);
  } else if (h > 23) return null;
  return (h * 3600 + Number(m[2]) * 60 + Number(m[3] ?? 0)) / 86400;
}

/** A limit as a number, as typed for a rule of this kind (null when it doesn't read). */
export function limitNumber(kind: ValidationKind, text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  if (kind === 'date') { const d = readDate(t); if (d !== null) return d; }
  if (kind === 'time') { const d = readTime(t); if (d !== null) return d; }
  const v = readTyped(t).value;
  return typeof v === 'number' ? v : null;
}

/** A number from a file shown as the dialog would have it typed (a date as 2026-01-31). */
export function limitText(kind: ValidationKind, n: number): string {
  if (kind === 'date' && Number.isInteger(n)) return formatValue(n, 'yyyy-mm-dd').text;
  if (kind === 'time' && n >= 0 && n < 1) return formatValue(n, Math.round(n * 86400) % 60 ? 'hh:mm:ss' : 'hh:mm').text;
  return String(n);
}

// ---------------------------------------------------------------- checking a value

/** What the rule needs from the workbook: a formula worked out for a cell, and a sheet by name. */
export interface ValidationHost {
  formulaAt(formula: string, home: { row: number; col: number }, row: number, col: number): Value;
  sheetNamed(name: string): Sheet | undefined;
  /** A list's source that isn't a plain reference (a defined name, =OFFSET(…)) worked out with its block kept whole. */
  formulaArg?(formula: string, home: { row: number; col: number }, row?: number, col?: number): Arg;
  /** The formula a defined name stands for (=Sheet1!$H$1:$H$9), or undefined when there is no such name. */
  nameFormula?(name: string): string | undefined;
}

const homeOf = (v: Validation) => ({ row: v.ranges[0]?.r1 ?? 0, col: v.ranges[0]?.c1 ?? 0 });

/** What a limit that reads an empty cell is worked out as, to tell it from a limit that is 0. */
const EMPTY_LIMIT = Symbol('empty limit');
type Limit = number | null | typeof EMPTY_LIMIT;

/**
 * A limit worked out for a cell (a formula moves with the cell, as in a copied formula). A
 * formula that reads an empty cell gives EMPTY_LIMIT: with Ignore Blank on, the limits are not
 * checked (the type still is), as in Excel; with it off, the empty cell counts as 0, as it does
 * in a formula, rather than turning every value away while the cell is empty. A formula that
 * gives an empty string is not an empty cell and counts as 0.
 */
function limit(v: Validation, text: string | undefined, host: ValidationHost, row: number, col: number): Limit {
  if (text === undefined) return null;
  if (text.trim().startsWith('=')) {
    const got = host.formulaAt(text.trim(), homeOf(v), row, col);
    if (got === null) return EMPTY_LIMIT;
    if (got === '') return 0;
    return typeof got === 'number' ? got : typeof got === 'boolean' ? Number(got) : null;
  }
  return limitNumber(v.kind, text);
}

/** A rule's limits worked out for a cell. */
function limitsOf(v: Validation, host: ValidationHost, row: number, col: number): [Limit, Limit] {
  return [limit(v, v.value1, host, row, col), twoLimits(v) ? limit(v, v.value2, host, row, col) : null];
}

/** Does x pass a rule's limits? */
/**
 * Is x within the limits? `ignoreBlank` (Excel's Ignore blank, on): when a limit reads an empty
 * cell the limits aren't checked at all, only the type is (Excel 365: whole number between 1 and
 * an empty cell accepts 0, 5 and 1000000 but turns away 5.5 and text). With it off, an empty
 * limit counts as 0.
 */
function withinLimits(op: ValidationOp, x: number, [a, b]: [Limit, Limit], ignoreBlank: boolean): boolean {
  if (ignoreBlank && (a === EMPTY_LIMIT || b === EMPTY_LIMIT)) return true;
  return compare(op, x, a === EMPTY_LIMIT ? 0 : a, b === EMPTY_LIMIT ? 0 : b);
}

function compare(op: ValidationOp, x0: number, a0: number | null, b0: number | null): boolean {
  if (a0 === null) return false;
  // every comparison to 15 significant figures, as Excel does: 0.1+0.2 equals 0.3 and is not above it
  const x = sigFigs15(x0), a = sigFigs15(a0), b = b0 === null ? null : sigFigs15(b0);
  switch (op) {
    case 'between': return b !== null && x >= Math.min(a, b) && x <= Math.max(a, b);
    case 'notBetween': return b !== null && (x < Math.min(a, b) || x > Math.max(a, b));
    case 'equal': return x === a;
    case 'notEqual': return x !== a;
    case 'greaterThan': return x > a;
    case 'lessThan': return x < a;
    case 'greaterThanOrEqual': return x >= a;
    default: return x <= a;
  }
}

/** The cells of a list's source that can hold an item, row by row: a source of whole columns (=$A:$XFD) is not gone through cell by cell. */
function* cellsInUse(s: Sheet, R: Range): Iterable<{ r: number; c: number }> {
  const b = { ...R, r2: Math.min(R.r2, s.lastRow), c2: Math.min(R.c2, s.lastCol) };
  if (b.r2 < b.r1 || b.c2 < b.c1) return;
  if ((b.r2 - b.r1 + 1) * (b.c2 - b.c1 + 1) <= 2 * (s.cells.size + s.values.size)) {
    for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) yield { r, c };
    return;
  }
  const keys = new Set<number>();
  for (const m of [s.cells, s.values]) for (const k of m.keys()) if (inRange(b, rowOf(k), colOf(k))) keys.add(k);
  for (const k of [...keys].sort((x, y) => x - y)) yield { r: rowOf(k), c: colOf(k) };
}

/** An item of a list whose source is cells: what it shows, and the cell holding it. */
export interface ListCell { text: string; sheet: Sheet; row: number; col: number }

/**
 * For a list whose source is a block of cells: each item, in listItems' order, and the cell holding it, so a pick can
 * take the cell's own value (00123 the text, 12.5 the number) instead of reading the text shown again. Empty for any other source.
 */
export function listSourceCells(v: Validation, sheet: Sheet, host: ValidationHost, row?: number, col?: number): ListCell[] {
  const out: ListCell[] = [];
  const src = (v.value1 ?? '').trim();
  if (!src.startsWith('=')) return out;
  const home = homeOf(v);
  const tr = row ?? home.row, tc = col ?? home.col;
  const ref = splitRef(src, tr - home.row, tc - home.col);
  if (!ref) {
    const got = host.formulaArg?.(src, home, tr, tc);
    if (got !== null && got !== undefined && typeof got === 'object' && 'block' in got && got.at) {
      const s = got.sheet ? host.sheetNamed(got.sheet) : sheet;
      if (!s) return out;
      const { h, w } = extent(got), { r: r1, c: c1 } = got.at;
      for (const { r, c } of cellsInUse(s, { r1, c1, r2: r1 + h - 1, c2: c1 + w - 1 })) {
        const t = s.shownText(r, c);
        if (t !== '') out.push({ text: t, sheet: s, row: r, col: c });
      }
    }
    return out;
  }
  const s = ref.sheet ? host.sheetNamed(ref.sheet) : sheet;
  if (!ref.range || !s) return out;
  for (const { r, c } of cellsInUse(s, ref.range)) {
    const t = s.shownText(r, c);
    if (t !== '') out.push({ text: t, sheet: s, row: r, col: c });
  }
  return out;
}

/** A relative part moved off one edge of the sheet comes in at the other, as the rule's text is written when its cells change (nameFormulaAt), and as in Excel. */
const wrapped = (i: number, size: number): number => ((i % size) + size) % size;

/** A sheet-qualified reference ("Sheet2!$A$1:$A$5" or "'Reagent list'!A:A"), split and shifted by (dr, dc) for relative parts. */
function splitRef(text: string, dr = 0, dc = 0): { sheet?: string; range: Range | null; fixed: boolean } | null {
  const t = text.trim().replace(/^=/, '');
  const m = /^(?:'((?:[^']|'')+)'|([^'!]+))!(.+)$/.exec(t);
  const sheet = m ? (m[1] ?? m[2]).replace(/''/g, "'") : undefined;
  const ref = m ? m[3] : t;
  // whole columns ($H:$H) reach to the end of what's in use
  const col = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})$/.exec(ref);
  if (col) {
    const a = colIndex(col[2]), b = colIndex(col[4]);
    if (a < 0 || b < 0) return null;
    const c1 = col[1] ? a : wrapped(a + dc, MAX_COLS), c2 = col[3] ? b : wrapped(b + dc, MAX_COLS);
    const fixed = !!col[1] && !!col[3];
    // (one end over the edge and not the other, as below)
    const over = (i: number, abs: string) => !abs && (i + dc < 0 || i + dc >= MAX_COLS);
    if (over(a, col[1]) !== over(b, col[3])) return { sheet, range: null, fixed };
    if (c1 < 0 || c2 < 0 || c1 >= MAX_COLS || c2 >= MAX_COLS) return { sheet, range: null, fixed };
    return { sheet, range: normRange({ r1: 0, c1, r2: MAX_ROWS - 1, c2 }), fixed };
  }
  const parts = ref.split(':');
  if (parts.length > 2) return null;
  const p = parseCellRef(parts[0]), q = parseCellRef(parts[1] ?? parts[0]);
  if (!p || !q) return null;
  const r1 = p.absRow ? p.row : wrapped(p.row + dr, MAX_ROWS), c1 = p.absCol ? p.col : wrapped(p.col + dc, MAX_COLS);
  const r2 = q.absRow ? q.row : wrapped(q.row + dr, MAX_ROWS), c2 = q.absCol ? q.col : wrapped(q.col + dc, MAX_COLS);
  const fixed = p.absRow && p.absCol && q.absRow && q.absCol;
  // (one end over the edge and not the other: the two would change places and take in the sheet between)
  const over = (c: { row: number; col: number; absRow: boolean; absCol: boolean }) => [!c.absRow && (c.row + dr < 0 || c.row + dr >= MAX_ROWS), !c.absCol && (c.col + dc < 0 || c.col + dc >= MAX_COLS)];
  if (parts.length === 2 && over(p).some((x, i) => x !== over(q)[i])) return { sheet, range: null, fixed };
  if (r1 < 0 || c1 < 0 || r2 < 0 || c2 < 0 || r1 >= MAX_ROWS || r2 >= MAX_ROWS || c1 >= MAX_COLS || c2 >= MAX_COLS) {
    return { sheet, range: null, fixed };
  }
  return { sheet, range: normRange({ r1, c1, r2, c2 }), fixed };
}

/** Each list source formula's answer to isFixedList (with the formulas of the names it uses), read once. */
const FIXED_SOURCES = new Map<string, boolean>();

/** A formula's text with the formulas of the defined names it uses, and theirs, after it (null when it uses more than 64 names, too many to check). */
function withNameFormulas(src: string, host: ValidationHost): string | null {
  if (!host.nameFormula) return src;
  const seen = new Set<string>();
  const parts = [{ text: src, on: undefined as string | undefined }];
  for (let i = 0; i < parts.length; i++) {
    let tokens;
    try { tokens = tokenize(parts[i].text.replace(/^\s*=/, '')); } catch { return null; }
    for (const t of tokens) {
      if (t.t !== 'name' && t.t !== 'fn') continue;
      // (a name in the formula of Data!Choices is one of Data's own first, or the workbook's as this sheet reads it: both are looked at)
      const { sheet, name } = nameParts(t.v), on = parts[i].on;
      for (const [as, from] of sheet !== undefined ? [[t.v, sheet]] : on !== undefined ? [[`${on}!${name}`, on], [name, undefined]] : [[name, undefined]]) {
        const key = as!.toUpperCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const f = host.nameFormula(as!);
        if (f === undefined) continue;
        if (parts.length > 64) return null;
        parts.push({ text: f.trim().startsWith('=') ? f.trim() : '=' + f.trim(), on: from });
      }
    }
  }
  return parts.map((p) => p.text).join('\u0000');
}

/**
 * Does this list rule produce the same items for every cell in its range (safe to cache across cells)?
 * A typed list, a reference with $ throughout, and a formula with no relative reference, no ROW() or
 * COLUMN() of its own cell, no INDIRECT (its text may be relative, as INDIRECT("RC[-1]",FALSE)) and
 * no @ (which picks the value in the cell's own row or column) do: a defined name (=Catalysts) or
 * =OFFSET($H$1,0,0,5). The formulas of the names it uses are checked the same way, as Excel works a
 * name out for the cell (a name =OFFSET(Sheet1!$H$1,ROW()-1,0,1,3) gives each row its own list).
 */
function isFixedList(v: Validation, host: ValidationHost): boolean {
  const src = (v.value1 ?? '').trim();
  if (!src.startsWith('=')) return true;
  const ref = splitRef(src);
  if (ref) return ref.fixed;
  const all = withNameFormulas(src, host);
  if (all === null) return false;
  let fixed = FIXED_SOURCES.get(all);
  if (fixed === undefined) {
    // (a formula copied a row down and a column across that reads the same has no relative reference)
    fixed = all.split('\u0000').every((f) => shiftFormula(f, 1, 1) === f && !/\b(?:ROW|COLUMN)\s*\(\s*\)|\bINDIRECT\s*\(|@/i.test(f.replace(/"(?:[^"]|"")*"/g, '""')));
    if (FIXED_SOURCES.size > 1000) FIXED_SOURCES.clear();
    FIXED_SOURCES.set(all, fixed);
  }
  return fixed;
}

/** One item of a list rule: as the drop-down shows it, and the value its cell holds (what the drop-down puts in), when it comes from one. */
export interface ListItem { text: string; value?: Value }

/** The items of a list rule, as the drop-down shows them (cells' items as they show). */
export function listItems(v: Validation, sheet: Sheet, host: ValidationHost, row?: number, col?: number): string[] {
  const home = homeOf(v);
  return (readList(v, sheet, host, row ?? home.row, col ?? home.col) ?? []).map((x) => x.text);
}

/**
 * The items of a list rule, or null when its source can't be worked out here (a formula this
 * program can't follow): such a rule lets values through rather than turning every one away.
 */
function readList(v: Validation, sheet: Sheet, host: ValidationHost, row: number, col: number): ListItem[] | null {
  const src = (v.value1 ?? '').trim();
  if (!src) return [];
  if (!src.startsWith('=')) return typedListItems(src).map((text) => ({ text }));
  const home = homeOf(v);
  const ref = splitRef(src, row - home.row, col - home.col);
  if (!ref) return formulaList(src, v, sheet, host, row, col);
  const s = ref.sheet ? host.sheetNamed(ref.sheet) : sheet;
  if (!s || !ref.range) return [];
  const out: ListItem[] = [];
  for (const { r, c } of cellsInUse(s, ref.range)) {
    const t = s.shownText(r, c);
    if (t !== '') out.push({ text: t, value: s.value(r, c) });
  }
  return out;
}

/** A list whose source is a defined name (=Catalysts, the usual way in Excel) or a formula (=OFFSET(…)): the cells it names, as they show. */
function formulaList(src: string, v: Validation, sheet: Sheet, host: ValidationHost, row: number, col: number): ListItem[] | null {
  if (!host.formulaArg) return null;
  const got = host.formulaArg(src, homeOf(v), row, col);
  if (got !== null && typeof got === 'object' && 'block' in got) {
    const s = got.sheet ? host.sheetNamed(got.sheet) : sheet;
    const out: ListItem[] = [];
    const { h, w } = extent(got);
    // a whole column (=$H:$H named) is read by the cells in use, as a plain reference is
    if (got.at && s) {
      const { r: r1, c: c1 } = got.at;
      for (const { r, c } of cellsInUse(s, { r1, c1, r2: r1 + h - 1, c2: c1 + w - 1 })) {
        const t = s.shownText(r, c);
        if (t !== '') out.push({ text: t, value: s.value(r, c) });
      }
      return out;
    }
    for (let i = 0; i < h; i++) {
      for (let j = 0; j < w; j++) {
        const value = got.block[i]?.[j] ?? null, t = plainText(value);
        if (t !== '') out.push({ text: t, value });
      }
    }
    return out;
  }
  if (isError(got)) return null;
  const t = plainText(got);
  return t === '' ? [] : [{ text: t, value: got }];
}

/** A value's own text, without its cell's number format (5, not 5.00). */
function plainText(v: Value): string {
  const t = toText(v);
  return typeof t === 'string' ? t : '';
}

/**
 * Is a value one of a list's items, as it shows or as its cell holds it (121.93 shown as 121.9 is both)? Capitals
 * don't matter; a number matches an item that reads as the same number.
 */
function inList(items: readonly ListItem[], value: Value, shown: string): boolean {
  const want = shown.trim().toLowerCase(), own = plainText(value).trim().toLowerCase();
  return items.some((x) => {
    const item = x.text.trim().toLowerCase();
    if (item === want || item === own) return true;
    if (typeof value !== 'number') return typeof x.value === 'string' && x.value !== '' && x.value.trim().toLowerCase() === own;
    if (x.value === value) return true;
    const n = readTyped(x.text.trim()).value;
    return typeof n === 'number' && n === value;
  });
}

/**
 * Does a cell's value pass the rule? (`shown` is the value as the cell shows it.) `lists` keeps
 * each list rule's items while many cells are checked at once.
 */
export function passes(v: Validation, value: Value, shown: string, sheet: Sheet, host: ValidationHost, row: number, col: number, lists?: Map<Validation, ListItem[] | null>): boolean {
  if (v.kind === 'any') return true;
  if (value === null || value === '') return !v.noBlank;
  const op = v.op ?? 'between';
  // Ignore Blank: an empty cell among the limits skips the limits; the type still counts
  // (as Excel 365 does: whole number between 1 and an empty cell turns 5.5 and text away)
  if (isError(value)) return false;
  // (the limits, which may be formulas, are worked out only once the value is of the right type)
  const limits = () => limitsOf(v, host, row, col);
  const ib = !v.noBlank;
  switch (v.kind) {
    case 'whole':
      return typeof value === 'number' && Number.isInteger(value) && withinLimits(op, value, limits(), ib);
    case 'decimal': case 'date':
      return typeof value === 'number' && withinLimits(op, value, limits(), ib);
    case 'time':
      // a time compares by its time of day
      return typeof value === 'number' && withinLimits(op, value - Math.floor(value), limits(), ib);
    case 'length':
      // the length of the value itself, not of how its number format shows it ($1,234.50 is 1234.5)
      return withinLimits(op, plainText(value).length, limits(), ib);
    case 'list': {
      // Excel matches list items without minding capitals
      const fixed = isFixedList(v, host);
      let items = fixed ? lists?.get(v) : undefined;
      if (items === undefined) { items = readList(v, sheet, host, row, col); if (fixed) lists?.set(v, items); }
      return items === null || inList(items, value, shown);
    }
    case 'custom': {
      if (!v.value1?.trim()) return true;
      const got = host.formulaAt(v.value1.trim().startsWith('=') ? v.value1.trim() : '=' + v.value1.trim(), homeOf(v), row, col);
      return got === true || (typeof got === 'number' && got !== 0);
    }
    // a kind from a newer version of the program: let the value through
    default:
      return true;
  }
}

/** "a whole number between 1 and 10", for alerts and the panel. */
export function describeValidation(v: Validation): string {
  const op = v.op ?? 'between';
  const lim = twoLimits(v) ? `${OP_NAMES[op]} ${v.value1 ?? ''} and ${v.value2 ?? ''}` : `${OP_NAMES[op]} ${v.value1 ?? ''}`;
  switch (v.kind) {
    case 'any': return 'any value';
    case 'whole': return `a whole number ${lim}`;
    case 'decimal': return `a number ${lim}`;
    case 'date': return `a date ${lim}`;
    case 'time': return `a time ${lim}`;
    case 'length': return `text with a length ${lim}`;
    case 'list': {
      const src = (v.value1 ?? '').trim();
      return src.startsWith('=') ? `one of the items in ${src.slice(1)}` : `one of: ${((items) => items.join(items.some((x) => x.includes(',')) ? '; ' : ', '))(typedListItems(src))}`;
    }
    case 'custom': return `a value for which ${v.value1 ?? ''} is TRUE`;
  }
}

/** The rule's ranges as text ("B2:B20, D2"). */
export const validationRangesText = (v: Validation): string => v.ranges.map(rangeName).join(', ');

/** Every cell in use that breaks a rule (for Circle Invalid Data). */
export function invalidCells(sheet: Sheet, host: ValidationHost): { row: number; col: number }[] {
  const out: { row: number; col: number }[] = [];
  // each list rule's items read once for every cell it covers, not again for each cell
  const lists = new Map<Validation, ListItem[] | null>();
  for (const v of sheet.validations) {
    if (v.kind === 'any') continue;
    for (const R of v.ranges) {
      const check = (r: number, c: number) => {
        const val = sheet.value(r, c);
        // empty cells aren't circled, even where blanks aren't allowed (as in Excel)
        if (val === null || val === '' || validationAt(sheet.validations, r, c) !== v) return;
        if (!passes(v, val, sheet.shownText(r, c), sheet, host, r, c, lists)) out.push({ row: r, col: c });
      };
      const r2 = Math.min(R.r2, sheet.lastRow), c2 = Math.min(R.c2, sheet.lastCol);
      // (one wholly past the cells in use has none)
      if (r2 < R.r1 || c2 < R.c1) continue;
      // (a large block, whole columns of a sheet with one cell far out say: only the cells that hold something)
      if ((r2 - R.r1 + 1) * (c2 - R.c1 + 1) > sheet.values.size) {
        const held = [...sheet.values.keys()].filter((k) => { const r = rowOf(k), c = colOf(k); return r >= R.r1 && r <= r2 && c >= R.c1 && c <= c2; });
        for (const k of held.sort((a, b) => a - b)) check(rowOf(k), colOf(k));
      } else for (let r = R.r1; r <= r2; r++) for (let c = R.c1; c <= c2; c++) check(r, c);
    }
  }
  return out;
}
