// The value typed into a filter's test (Rows with values less than 1,000), read as a cell entry is.

import type { Range } from './refs';
import { keyOf } from './refs';
import type { Sheet } from './workbook';
import { dateKind, formatValue } from './numfmt';
import { readTyped } from './values';

type Rows = Pick<Range, 'r1' | 'r2'>;

/**
 * What a filter compares with: the number typed (1,000, 50%, a date's day number), else the text.
 * In a column that holds only text, what isn't a plain number stays text ("1-2" is a code there, not a date).
 */
export function filterValue(s: Sheet, rows: Rows, col: number, text: string): number | string {
  const typed = readTyped(text).value;
  if (typeof typed !== 'number') return text;
  if (Number.isFinite(Number(text))) return typed;
  let words = false;
  for (let r = rows.r1; r <= rows.r2; r++) {
    const v = s.values.get(keyOf(r, col));
    if (v === undefined || v === null || v === '') continue;
    if (typeof v !== 'string') return typed;
    words = true;
  }
  return words ? text : typed;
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
