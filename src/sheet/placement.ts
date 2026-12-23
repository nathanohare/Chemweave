// What stands in the way of writing a block of results onto a sheet (a query's table, a PivotTable,
// Data Analysis output, a fitted line's cells). Cells that merely hold something are the caller's to ask about.

import type { Sheet } from './workbook';
import { Range, colOf, inRange, rangesOverlap, rowOf } from './refs';

/** What can't be written over: a dashboard sheet, or a table, PivotTable, merged block, What-If data table or array spilled from outside meeting the block. */
export interface InTheWay { what: 'dashboard' | 'merge' | 'table' | 'pivot' | 'dataTable' | 'array'; name?: string; at?: Range }

/** The first thing in the way of a block, or null. `own`: what the results replace (their own table or PivotTable, and the cells it filled last). */
export function inTheWay(s: Sheet, R: Range, own: { table?: number; pivot?: number; last?: Range } = {}): InTheWay | null {
  if (s.dashboard) return { what: 'dashboard' };
  // (where the last report already was is not newly in the way; a merge or table reaching out of it is, once the
  // report grows over the rest of it)
  const last = own.last;
  const meets = (a: Range) => rangesOverlap(a, R)
    && !(last && Math.max(a.r1, R.r1) >= last.r1 && Math.min(a.r2, R.r2) <= last.r2 && Math.max(a.c1, R.c1) >= last.c1 && Math.min(a.c2, R.c2) <= last.c2);
  const table = s.tables.find((t) => t.id !== own.table && meets(t.range));
  if (table) return { what: 'table', name: table.name, at: table.range };
  const pivot = s.pivots.find((p) => p.id !== own.pivot && p.last && rangesOverlap(p.last, R));
  if (pivot) return { what: 'pivot', name: pivot.name, at: pivot.last };
  const merge = s.merges.find(meets);
  if (merge) return { what: 'merge', at: merge };
  const data = s.dataTables.find((t) => meets(t.ref));
  if (data) return { what: 'dataTable', at: data.ref };
  // (an array whose own formula the block doesn't replace would only show #SPILL! afterward)
  for (const [k, a] of s.spills) if (!inRange(R, rowOf(k), colOf(k)) && meets(a)) return { what: 'array', at: a };
  return null;
}

/** A problem for the person: what (`subject`: "The output") would overlap, and what to do. */
export function inTheWayText(w: InTheWay, subject: string): string {
  if (w.what === 'dashboard') return `${subject} can't go on a dashboard sheet. Choose another sheet.`;
  const thing = w.what === 'table' ? `a table (${w.name})` : w.what === 'pivot' ? 'a PivotTable' : w.what === 'merge' ? 'merged cells' : w.what === 'array' ? 'the cells of a spilled array' : 'a data table';
  return `${subject} would overlap ${thing}. Choose an empty location.`;
}
