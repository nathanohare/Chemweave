// The value typed into a filter's test (Rows with values less than 1,000), read as a cell entry is.

import type { Range } from './refs';
import { keyOf } from './refs';
import type { CompareOp, Condition, Sheet } from './workbook';
import { dateKind, formatValue } from './numfmt';
import { readTyped } from './values';
import { formatUnit, powerTyped } from './units';

type Rows = Pick<Range, 'r1' | 'r2'>;

/**
 * What a filter compares with: the number typed (1,000, 50%, a date's day number), else the text.
 * One with a unit is in the column's own: 30 min in a column of hours is 0.5, and a unit the column can't be in stays text.
 * In a column that holds only text, what isn't a plain number stays text ("1-2" is a code there, not a date).
 */
export function filterValue(s: Sheet, rows: Rows, col: number, text: string): number | string {
  const typed = readTyped(text).value;
  if (typeof typed !== 'number' && !/^\s*[+\-−]?\.?\d/.test(text)) return text;
  if (typeof typed === 'number' && Number.isFinite(Number(text))) return typed;
  let words = false, other = false, first = -1;
  for (let r = rows.r1, seen = 0; r <= rows.r2 && seen < UNIT_CELLS; r++) {
    const v = s.values.get(keyOf(r, col));
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string') { words = true; continue; }
    other = true;
    if (typeof v !== 'number') continue;
    seen++;
    if (formatUnit(s.styleAt(r, col)?.numFmt ?? '')) { first = r; break; }
    if (first < 0) first = r;
  }
  if (first >= 0) return inUnit(s, first, col, typed, text);
  return typeof typed !== 'number' || (words && !other) ? text : typed;
}

/** A filter's test of a column's values as typed; one with a unit keeps it (`typed`), as the cells can be in several (1 h, 20 min). */
export function filterTest(s: Sheet, rows: Rows, col: number, op: CompareOp, text: string): Condition {
  const value = filterValue(s, rows, col, text), typed = readTyped(text);
  const unit = /^\s*[+\-−]?\.?\d/.test(text) && (typeof typed.value !== 'number' || !!formatUnit(typed.format ?? ''));
  return { kind: 'compare', op, value, ...(unit ? { typed: text } : {}) };
}

/**
 * What was typed with a unit, as a number in the unit a cell's format or its heading shows; the text itself where that unit
 * can't say it, and undefined for a cell with no unit. `had`: the answers so far, for the rows of one filter, by format and,
 * where the format shows no unit, by the one named beside or above the cell (a row's own label can name another: "Stock (mM)").
 */
export function rowLimit(s: Sheet, row: number, col: number, typed: string, had?: Map<string, number | string>): number | string | undefined {
  const code = s.styleAt(row, col)?.numFmt ?? '', named = formatUnit(code) ? '' : s.headerUnit(row, col);
  if (named === null) return undefined;
  const key = `${code}\n${named}`, known = had?.get(key);
  if (known !== undefined) return known;
  const got = inUnit(s, row, col, readTyped(typed).value, typed);
  had?.set(key, got);
  return got;
}

/** How many numbers of a column are looked at for one whose format shows a unit. */
const UNIT_CELLS = 1000;

/** What was typed, as a number in the unit a cell's format or its heading shows; the text itself where that unit can't say it. */
function inUnit(s: Sheet, row: number, col: number, typed: unknown, text: string): number | string {
  const unit = formatUnit(s.styleAt(row, col)?.numFmt ?? '');
  // (a minus sign, −, before a number is read as a hyphen is: this column holds numbers)
  const as = text.replace(/^\s*−/, '-').replace(/^(\s*[+-]?[\d.,]+e)−(?=\d)/i, '$1-');
  if (as !== text) typed = readTyped(as).value;
  // (a unit only this column's format knows, "0 kg", typed the same way)
  const same = unit ? /^\s*([+-]?[\d.,]+(?:e([+-]?\d{1,3}))?)(\s*)(\S.*)$/i.exec(as) : null;
  const { input } = same && same[4].trim() === unit && powerTyped(same[2], !same[3]) !== null ? { input: same[1] } : s.unitEntryAt(row, col, as);
  if (input.startsWith("'")) return text;
  const v = readTyped(input).value;
  return typeof v === 'number' ? v : typeof typed === 'number' ? typed : text;
}

/** A filter's value as its box shows it again: a date or percentage as the column shows them, when that reads back as the same number. */
export function filterText(s: Sheet, rows: Rows, col: number, value: number | string): string {
  if (typeof value !== 'number') return value;
  for (let r = rows.r1; r <= rows.r2; r++) {
    if (typeof s.values.get(keyOf(r, col)) !== 'number') continue;
    const code = s.styleAt(r, col)?.numFmt;
    if (!code || !(dateKind(code) || code.includes('%'))) break;
    const shown = formatValue(value, code).text;
    return readTyped(shown).value === value ? shown : String(value);
  }
  return String(value);
}
