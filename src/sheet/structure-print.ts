// What tells one cell's drawing from another. On its own, so cell-match.ts (which workbook.ts loads) doesn't load the
// chemistry file readers with it: they load workbook.ts themselves.

import type { Contents } from '../model';

/**
 * A fingerprint of a cell's drawing: everything in it, places rounded to 0.01. The same drawing
 * gives the same text; any change to its chemistry, layout or marks gives another. Which of its warnings
 * are ignored is no change to the drawing (a 3D record of an SD file stays as it was); `ignored`: that too.
 */
export function structurePrint(c: Contents, ignored = false): string {
  // every field of every atom, bond, caption, arrow and shape (numbers to 0.01, keys in order), so
  // no change the molfile writer would carry (a map number, an attachment, a chiral flag) can pass
  // as "unchanged" and lose the edit (review F1-R05)
  const tidy = (v: unknown): unknown => {
    if (typeof v === 'number') return Math.round(v * 100) / 100;
    if (Array.isArray(v)) return v.map(tidy);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, tidy((v as Record<string, unknown>)[k])]));
    return v;
  };
  const own = (list: readonly object[]) => (ignored ? list : list.map((x) => ('ignored' in x || 'ignoreWarnings' in x ? { ...x, ignored: undefined, ignoreWarnings: undefined } : x)));
  return JSON.stringify(tidy([own(c.atoms), own(c.bonds), own(c.captions), c.arrows, own(c.shapes)]));
}
