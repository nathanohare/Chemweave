// What stands in the way of writing a block of results onto a sheet (a query's table, a PivotTable,
// Data Analysis output, a fitted line's cells). Cells that merely hold something are the caller's to ask about.

import type { Sheet } from './workbook';
import { Range, rangesOverlap } from './refs';

/** What can't be written over: a dashboard sheet, or a table, PivotTable, merged block or What-If data table meeting the block. */
export interface InTheWay { what: 'dashboard' | 'merge' | 'table' | 'pivot' | 'dataTable'; name?: string; at?: Range }

/** The first thing in the way of a block, or null. `own`: what the results replace (their own table or PivotTable, and the cells it filled last). */
export function inTheWay(s: Sheet, R: Range, own: { table?: number; pivot?: number; last?: Range } = {}): InTheWay | null {
  if (s.dashboard) return { what: 'dashboard' };
  // (a merge or table reaching into the last report was there with it, and is not newly in the way)
  const meets = (a: Range) => rangesOverlap(a, R) && !(own.last && rangesOverlap(a, own.last));
  const table = s.tables.find((t) => t.id !== own.table && meets(t.range));
  if (table) return { what: 'table', name: table.name, at: table.range };
  const pivot = s.pivots.find((p) => p.id !== own.pivot && p.last && rangesOverlap(p.last, R));
  if (pivot) return { what: 'pivot', name: pivot.name, at: pivot.last };
  const merge = s.merges.find(meets);
  if (merge) return { what: 'merge', at: merge };
  const data = s.dataTables.find((t) => meets(t.ref));
  return data ? { what: 'dataTable', at: data.ref } : null;
}

/** A problem for the person: what (`subject`: "The output") would overlap, and what to do. */
export function inTheWayText(w: InTheWay, subject: string): string {
  if (w.what === 'dashboard') return `${subject} can't go on a dashboard sheet. Choose another sheet.`;
  const thing = w.what === 'table' ? `a table (${w.name})` : w.what === 'pivot' ? 'a PivotTable' : w.what === 'merge' ? 'merged cells' : 'a data table';
  return `${subject} would overlap ${thing}. Choose an empty location.`;
}
