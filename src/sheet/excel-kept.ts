// What a sheet keeps from an Excel file for Excel alone (src/io/xlsx-view.ts, ExcelSheetKept) and has cells'
// addresses in it: Allow Edit Ranges, the last sort and ignored errors. They move with the sheet's cells, as
// its other ranges do.

import type { ExcelSheetKept } from '../io/xlsx-view';
import { colName, MAX_COLS, MAX_ROWS, parseCellRef, parseRange, rangeName, type Range } from './refs';

/**
 * An address as a block after its cells moved (null: gone; undefined: not an address). Whole columns and rows (A:C, 2:3, or A1:C1048576) stay
 * whole, where they are now, however the address says them.
 */
function movedAddress(t: string, move: (r: Range) => Range | null): string | null | undefined {
  const [a, b, more] = t.replace(/\$/g, '').split(':');
  let r = parseRange(t), short = false;
  if (!r && b && more === undefined) {
    // (columns alone, or rows alone)
    const p = parseCellRef(`${a}1`), q = parseCellRef(`${b}1`), row = (x: string) => (/^\d{1,7}$/.test(x) ? Number(x) - 1 : -1);
    if (p && q && /^[A-Za-z]+$/.test(a + b)) r = { r1: 0, r2: MAX_ROWS - 1, c1: Math.min(p.col, q.col), c2: Math.max(p.col, q.col) };
    else if (row(a) >= 0 && row(b) >= 0 && Math.max(row(a), row(b)) < MAX_ROWS) r = { r1: Math.min(row(a), row(b)), r2: Math.max(row(a), row(b)), c1: 0, c2: MAX_COLS - 1 };
    short = true;
  }
  if (!r) return undefined;
  const cols = r.r1 === 0 && r.r2 === MAX_ROWS - 1, rows = r.c1 === 0 && r.c2 === MAX_COLS - 1;
  const to = move(r);
  if (!to) return null;
  if (cols) { to.r1 = 0; to.r2 = MAX_ROWS - 1; }
  if (rows) { to.c1 = 0; to.c2 = MAX_COLS - 1; }
  return !short ? rangeName(to) : cols ? `${colName(to.c1)}:${colName(to.c2)}` : `${to.r1 + 1}:${to.r2 + 1}`;
}

/**
 * A kept element's addresses (sqref lists, and a sort's ref) after its sheet's cells moved: `move` gives where a block is now, or
 * null when it is gone. An element left with none of its addresses goes, a sort with any of them gone goes whole, and
 * '' is what is left when all go.
 */
function movedKept(kept: string, move: (r: Range) => Range | null): string {
  const at = (text: string): string => text.trim().split(/\s+/).flatMap((t) => { const to = movedAddress(t, (r) => { const x = move(r); return x && { ...x }; }); return to === undefined ? [t] : to === null ? [] : [to]; }).join(' ');
  if (kept.startsWith('<sortState')) {
    let gone = false;
    const out = kept.replace(/ ref="([^"]*)"/g, (_, t: string) => { const to = at(t); if (!to) gone = true; return ` ref="${to}"`; });
    return gone ? '' : out;
  }
  // (each protectedRange or ignoredError: with children, or closed at once)
  let left = 0;
  const out = kept.replace(/<(protectedRange|ignoredError)(\s[^>]*?)?(?:\/>|>[^]*?<\/\1>)/g, (el) => {
    const now = el.replace(/ sqref="([^"]*)"/, (_, t: string) => { const to = at(t); return to ? ` sqref="${to}"` : ''; });
    if (!now.includes(' sqref="')) return '';
    left++;
    return now;
  });
  return left ? out : '';
}

/** A sheet's kept settings with the addresses in them moved with its cells (the same object when none changed). */
export function moveSheetKept(k: ExcelSheetKept, move: (r: Range) => Range | null): ExcelSheetKept {
  const out = { ...k };
  let changed = false;
  for (const name of ['protectedRanges', 'sortState', 'ignoredErrors'] as const) {
    const was = k[name];
    if (!was) continue;
    const now = movedKept(was, move);
    if (now === was) continue;
    changed = true;
    if (now) out[name] = now;
    else { delete out[name]; if (name === 'sortState') delete out.sortDxfs; }
  }
  return changed ? out : k;
}

/** A table's kept sort moved with its cells (undefined: gone). */
export const moveSortKept = (kept: string, move: (r: Range) => Range | null): string | undefined => movedKept(kept, move) || undefined;
