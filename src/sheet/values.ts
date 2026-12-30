// What a cell holds once worked out: a number, text, TRUE/FALSE, nothing, or an error such as
// #DIV/0!. Also how typed text becomes a value (as Excel reads it), and how values compare.

import { readWithUnit } from './units';
import { readDateTime, formulaDateFormat } from './dates';

/** An error value. The codes are Excel's, plus #CIRC! for a formula that depends on itself. */
export class CellError {
  constructor(public code: string, public detail = '') {}
  toString(): string { return this.code; }
}

/** The chemistry engine could not finish a request. It keeps the usual spreadsheet error code. */
export class ChemistryEngineError extends CellError {}

export const ERR = {
  div0: (detail = 'Divided by zero') => new CellError('#DIV/0!', detail),
  value: (detail = 'Wrong value type') => new CellError('#VALUE!', detail),
  ref: (detail = 'A cell that no longer exists') => new CellError('#REF!', detail),
  name: (detail = 'Unrecognized name or function') => new CellError('#NAME?', detail),
  num: (detail = 'A number out of range') => new CellError('#NUM!', detail),
  na: (detail = 'Not available') => new CellError('#N/A', detail),
  circ: () => new CellError('#CIRC!', 'This formula uses its own result (a circular reference)'),
  /** An array result that can't spill into the cells it needs (something is in the way). */
  spill: (detail = 'The array result needs more cells, but non-empty cells are in the way') => new CellError('#SPILL!', detail),
  /** A calculation Excel can't finish: an empty array, or a LAMBDA left uncalled. */
  calc: (detail = 'The calculation gives nothing to show') => new CellError('#CALC!', detail),
  /** Still being worked out (structure properties come from the chemistry engine a moment later). */
  busy: () => new CellError('#BUSY!', 'Calculating…'),
  /** A field asked of something that isn't a data type (a compound), or that its card doesn't have. */
  field: (detail = 'No such field') => new CellError('#FIELD!', detail),
};

/** The error codes Excel itself knows (others are saved as #VALUE!). */
export const EXCEL_ERRORS = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A', '#SPILL!', '#CALC!', '#FIELD!'];

/** The error codes typing gives (the ones an Excel file has a code for). */
const TYPED_ERRORS = ['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A'];

export type Value = number | string | boolean | null | CellError;

export const isError = (v: unknown): v is CellError => v instanceof CellError;

/**
 * The largest of some numbers, as Math.max gives, without passing each one as an argument:
 * Math.max(...list) runs out of stack past about 120,000 items (a long paste or column).
 */
export function maxOf(xs: Iterable<number>, start = -Infinity): number {
  let m = start;
  for (const x of xs) m = Math.max(m, x);
  return m;
}

/** The smallest of some numbers, as Math.min gives (see maxOf). */
export function minOf(xs: Iterable<number>, start = Infinity): number {
  let m = start;
  for (const x of xs) m = Math.min(m, x);
  return m;
}

/** What typed text means, and a number format it suggests (typing 5% shows as a percentage). */
export interface Typed {
  value: Value;
  formula?: string;
  /** Excel picks a format for some typing: "5%" → 0%, "1.5E-3" → 0.00E+00. */
  format?: string;
}

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/**
 * Longer text than this is never a number, percentage, date or number with a unit, so it isn't
 * run through those checks (a workbook can hold the same megabyte of text in thousands of cells).
 */
const MAX_TYPED = 255;
const GROUPED = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/;

/** Read what was typed into a cell. Starting with = makes a formula; with ' keeps it as text. */
export function readTyped(input: string): Typed {
  if (input === '') return { value: null };
  if (input.length > 1 && input[0] === '=') return { value: null, formula: input, format: formulaDateFormat(input) };
  if (input[0] === "'") return { value: input.slice(1) };
  // typing an error's own code (#N/A, in any capitals) gives that error, as in Excel: only the seven codes a file can hold
  // (the maintainer: text that only looks like one is typed with a leading ', and #SPILL! and the others stay text)
  if (input[0] === '#') {
    const up = input.toUpperCase();
    if (TYPED_ERRORS.includes(up)) return { value: new CellError(up) };
  }
  const s = input.trim();
  if (s.length > MAX_TYPED) return { value: input };
  if (NUMBER.test(s)) {
    const v = Number(s);
    // (too large for a number, 1E500: text, as Excel keeps it)
    if (!Number.isFinite(v)) return { value: input };
    return { value: v, format: /e/i.test(s) ? '0.00E+00' : undefined };
  }
  // (a number format has 30 decimal places at most)
  if (GROUPED.test(s)) {
    const dec = Math.min(30, s.includes('.') ? s.split('.')[1].length : 0);
    return { value: Number(s.replace(/,/g, '')), format: dec ? `#,##0.${'0'.repeat(dec)}` : '#,##0' };
  }
  const pct = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*%$/.exec(s);
  if (pct) {
    const dec = Math.min(30, pct[1].includes('.') ? pct[1].split('.')[1].length : 0);
    return { value: Number(pct[1]) / 100, format: dec ? `0.${'0'.repeat(dec)}%` : '0%' };
  }
  // a date or time (10/22/2026, 2026-10-22, 22-Oct-26, 2:30 PM): its day number, shown as typed
  const date = readDateTime(s, true);
  if (date) return { value: date.value, format: date.format };
  // a number with a unit (-78 °C, 5 mol%): the number, shown with the unit
  const unit = readWithUnit(s);
  if (unit) return unit;
  const up = s.toUpperCase();
  if (up === 'TRUE' || up === 'FALSE') return { value: up === 'TRUE' };
  return { value: input };
}

/** Does a number meet a format's condition, [<=1]? */
const meets = (n: number, op: string, than: number): boolean => (op === '<' ? n < than : op === '<=' ? n <= than : op === '>' ? n > than : op === '>=' ? n >= than : op === '=' ? n === than : n !== than);

/**
 * Whether a number format shows numbers as percentages: a % that is not in quotes, a space as wide as one
 * (_%) or a fill (*%), in the parts for positive and for negative numbers. `n`: whether it shows this number so (0.0%;General
 * shows one below 0 as it is).
 */
export function isPercent(numFmt: string | undefined, n = 1): boolean {
  if (!numFmt?.includes('%')) return false;
  const plain = numFmt.replace(/"[^"]*"|[\\_*]./g, '');
  // (with conditions, [=0]0;0.0%, the part that shows this number)
  const shows = /\[[<>=]/.test(plain) ? plain.split(';').slice(0, 3).map((part) => ({ part, at: /\[(<=|>=|<>|<|>|=)\s*(-?[\d.]+)\]/.exec(part) })) : [];
  const shown = shows.find(({ at }) => at && meets(n, at[1], Number(at[2]))) ?? shows.find(({ at }) => !at) ?? shows[0];
  if (shown) return shown.part.replace(/\[[^\]]*\]/g, '').includes('%');
  const parts = plain.replace(/\[[^\]]*\]/g, '').split(';').slice(0, 2);
  return parts[0].includes('%') && (parts.length < 2 || parts[1].includes('%') || (!/[0#?]/.test(parts[1]) && !(n < 0 && /general/i.test(parts[1]))));
}

/** What a number in a cell formatted as a percentage is edited as, as in Excel's formula bar: 0.95 is 95%. Null for any other cell. */
export function percentToEdit(input: string, numFmt: string | undefined): string | null {
  const s = input.trim();
  if (!isPercent(numFmt, Number(s)) || !NUMBER.test(s)) return null;
  const n = Number((Number(s) * 100).toPrecision(15));
  // (very large and very small ones are left as they are held: 1E-9 is no clearer as 1E-7%)
  return Number.isFinite(n) && !/e/i.test(String(n)) ? `${n}%` : null;
}

/**
 * Excel's automatic percent entry: a number typed into a cell already formatted as a percentage
 * is a percentage when it is 1 or more (95 is 95%), and a fraction already below 1 (0.5 is 50%).
 * Returns what to keep as the cell's typing (95 becomes 95%, so the formula bar shows what is meant).
 */
export function percentEntry(input: string, numFmt: string | undefined): string {
  const s = input.trim();
  if (!isPercent(numFmt, Number(s))) return input;
  if (!NUMBER.test(s) || /e/i.test(s) || Math.abs(Number(s)) < 1) return input;
  return `${s}%`;
}

/** A value as a number for arithmetic (empty is 0, TRUE is 1, number-like text is read). */
export function toNumber(v: Value): number | CellError {
  if (v === null) return 0;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof CellError) return v;
  const t = v.trim();
  // (empty text is not a number, as in Excel: ""+1, ABS("") and SUM("") are #VALUE!; an argument left
  // empty, as in MOD(5,) or NPV(0.1,100,,200), is read as 0 by numArg and numbers in args.ts instead)
  if (t === '') return ERR.value('Empty text is not a number');
  if (t.length > MAX_TYPED) return ERR.value(`"${v.slice(0, 20)}…" is not a number`);
  const typed = readTyped(t);
  // text with a unit stays text in formulas, as in Excel ("5 M"*2 is #VALUE!); typed into a cell it is a number
  if (typeof typed.value === 'number' && !typed.formula && !readWithUnit(t)) return typed.value;
  // dates and times written as text work in arithmetic, as in Excel ("2026-10-22"+7)
  const date = readDateTime(t);
  if (date) return date.value;
  return ERR.value(`"${v}" is not a number`);
}

/** A value as text, as Excel joins it with & (numbers written plainly). */
export function toText(v: Value): string | CellError {
  if (v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof CellError) return v;
  return numberText(v);
}

/** A number written as Excel's General format writes it in a formula result: up to 15 significant figures. */
export function numberText(n: number): string {
  if (!Number.isFinite(n)) return '#NUM!';
  if (n === 0) return '0';
  const s = String(Number(n.toPrecision(15)));
  // the exponent has at least two digits, as Excel writes it (1E-07, not 1E-7)
  return s.includes('e') ? s.replace('e+', 'E+').replace('e-', 'E-').replace(/E([+-])(\d)$/, 'E$10$2') : s;
}

/** TRUE or FALSE for IF and the like. */
export function toBool(v: Value): boolean | CellError {
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v instanceof CellError) return v;
  const u = v.trim().toUpperCase();
  if (u === 'TRUE') return true;
  if (u === 'FALSE') return false;
  return ERR.value(`"${v}" is not TRUE or FALSE`);
}

/** A number rounded to the 15 significant figures Excel keeps. */
export const sigFigs15 = (n: number): number => (Number.isFinite(n) ? Number(n.toPrecision(15)) : n);

/** Excel's order when sorting and comparing: numbers, then text (ignoring case), then TRUE/FALSE. */
const rank = (v: Value): number => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);

/** Compare two values: negative, zero or positive. Empty counts as 0 against a number and "" against text. */
export function compareValues(a: Value, b: Value): number {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  // numbers compare at 15 significant figures, as Excel does (so 0.1+0.2 = 0.3)
  if (typeof a === 'number') return sigFigs15(a) - sigFigs15(b as number);
  if (typeof a === 'string') {
    const x = a.toLowerCase(), y = (b as string).toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  if (typeof a === 'boolean') return Number(a) - Number(b as boolean);
  return 0;
}

/** Two values the same, as = compares them. */
export const sameValue = (a: Value, b: Value): boolean => compareValues(a, b) === 0;
