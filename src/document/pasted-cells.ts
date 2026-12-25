// Cells copied from a spreadsheet here and pasted into a document: their structures go in the
// table's cells as figures (ui/pasted-cell-drawings.ts does it for slides and drawings).

import type { Contents } from '../model';
import type { DocStyle } from '../style';
import type { PastedRows } from '../io/table-clip';
import { fitted, hasDrawings } from '../ui/pasted-cell-drawings';
import { objectRun, type DocObject } from './document';
import { cellMargins } from './table-styles';

/**
 * Pasted cells for a document's table: each structure an object of the document (numbered from
 * `first`) in its cell. `width`: how wide each column must be for its structures, margins and all.
 */
export function cellsForDocument(rows: PastedRows, first: number, to: DocStyle, size: (d: Contents, style: DocStyle) => { w: number }): { rows: PastedRows; objects: Record<number, DocObject>; width: Map<number, number> } {
  const objects: Record<number, DocObject> = {}, width = new Map<number, number>();
  if (!hasDrawings(rows)) return { rows, objects, width };
  let id = first;
  const out = rows.map((row) => row.map((cell, c) => {
    if (!cell.drawing) return cell;
    const { drawing, paras: _, ...rest } = cell;
    const contents = fitted(drawing, to).contents();
    objects[id] = { kind: 'drawing', contents };
    const m = cellMargins({ cols: [], rows: [], head: 0, lines: 'grid' }, 0, 0);
    if ((cell.span ?? 1) === 1) width.set(c, Math.max(width.get(c) ?? 0, size(contents, to).w + m.left + m.right));
    return { ...rest, runs: [objectRun(id++, {})] };
  }));
  return { rows: out, objects, width };
}
