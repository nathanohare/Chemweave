// Does a cell hold something of its own that a block of results, a template or a Total Row would write over?

import type { Cell, Sheet } from './workbook';
import { hashOf } from '../text/hash';
import { type Range, colOf, inRange, rangesOverlap, rowOf } from './refs';

/** Text or a formula, a drawn structure, a link, a Compound card, a picture placed in the cell or an array formula (formatting and notes alone are not content). */
export const cellHoldsContent = (c: Cell | undefined): boolean =>
  !!c && (!!c.input || !!c.structure || !!c.link || !!c.compound || !!c.array || !!c.rich);

/** What of its own a cell holds, as text, to tell whether it was changed meanwhile ('' for nothing: formatting alone is none). */
export const contentOf = (c: Cell | undefined): string => (c && cellHoldsContent(c) ? JSON.stringify([c.input, c.runs, c.structure?.id, c.link, c.compound, c.array, c.rich]) : '');

/** A text to compare with later: a long one by its hash. */
export const shortText = (text: string): string => (text.length > 100 ? hashOf(text) : text);

/** What the cells of `area` hold of their own, to tell whether any of it was changed meanwhile (a long text by its hash: all of a large sheet's would be more than a string can hold), but for those in `but`: agreed to be written over for these, not for what comes in while the question is open. */
export function contentsIn(s: Sheet, area: Range, but?: Range | null): string {
  const out: string[] = [];
  // (the same text in many cells, as Excel keeps it once, is hashed once)
  const hashes = new Map<string, string>();
  const short = (text: string): string => {
    let h = text.length > 100 ? hashes.get(text) : text;
    if (h === undefined) hashes.set(text, (h = shortText(text)));
    return h;
  };
  for (const k of s.keysIn(area).sort((a, b) => a - b)) {
    if (but && inRange(but, rowOf(k), colOf(k))) continue;
    const c = s.cells.get(k), typed = c?.input ?? '';
    const text = typed.length > 100 ? `${short(typed)} ${contentOf({ ...c, input: undefined })}` : contentOf(c);
    if (text) out.push(`${k} ${short(text)}`);
  }
  return out.join(' ');
}

/** Whether a merged block over these rows reaches over both column `col` and the one before: a column put in there would widen it, and what goes in the column would be under it. */
export const mergedAcross = (s: Sheet, col: number, r1: number, r2: number): boolean => s.merges.some((m) => m.c1 < col && m.c2 >= col && m.r1 <= r2 && m.r2 >= r1);

/**
 * Whether a cell shows something it holds nothing for: a property column's value (not the blank one
 * it has beside a row with no structure), or a cell of an array spilled from another, which can't be
 * written in without breaking the array.
 */
export function calculatedAt(s: Sheet, key: number): boolean {
  if (s.spillOwner.has(key)) return true;
  if (!s.formulas.has(key) || s.cells.get(key)?.input) return false;
  const v = s.values.get(key);
  return v !== undefined && v !== null && v !== '';
}

/**
 * Whether cells of `area` show something worked out with no input of their own, which a block of
 * results written there would replace: a property column's values, an array's spilled ones, or the results of a What-If data table.
 */
export function calculatedIn(s: Sheet, area: Range): boolean {
  for (const [c, d] of s.colDefs) if (d.firstRow <= s.lastDataRow && rangesOverlap(area, { r1: d.firstRow, r2: s.lastDataRow, c1: c, c2: c })) return true;
  for (const r of s.spills.values()) if (rangesOverlap(area, r)) return true;
  return s.dataTables.some((t) => rangesOverlap(t.ref, area));
}
