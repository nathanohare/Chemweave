// What a sheet keeps from an Excel file for Excel alone (src/io/xlsx-view.ts, ExcelSheetKept) and has cells'
// addresses in it: Allow Edit Ranges, the last sort and ignored errors. They move with the sheet's cells, as
// its other ranges do.

import type { ExcelSheetKept } from '../io/xlsx-view';
import { parseRange, rangeName, type Range } from './refs';

/**
 * A kept element's addresses (sqref lists, and a sort's ref) after its sheet's cells moved: `move` gives where a block is now, or
 * null when it is gone. An element left with none of its addresses goes, a sort with any of them gone goes whole, and
 * '' is what is left when all go.
 */
function movedKept(kept: string, move: (r: Range) => Range | null): string {
  const at = (text: string): string => text.trim().split(/\s+/).flatMap((t) => { const r = parseRange(t), to = r && move(r); return !r ? [t] : to ? [rangeName(to)] : []; }).join(' ');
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
