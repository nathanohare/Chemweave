// How wide a document table's cells can be, measured as the layout sets their text: each cell's
// text on one line (the widest it wants) and its widest unbreakable piece (a word, the part of a
// hyphenated name up to a hyphen, a picture: the narrowest it goes without breaking a word).
// AutoFit to Contents (si/table-format.ts fitColumnWidths) shares the width out from these.

import type { TableData } from '../model';
import * as rt from '../richtext';
import { breakPoints } from '../text/layout';
import { isCovered, spanOf } from '../table';
import { OBJECT_CHAR, type DocText } from './document';
import { DocLayouter } from './doc-layout';
import { docMeasure, figures } from './doc-file';
import type { CellWidthRange } from '../si/table-format';

/** Each cell's widths (null for one spanning columns or covered by another), in points with its margins. */
export function cellWidthRanges(lay: DocLayouter, t: DocText, tb: TableData): (CellWidthRange | null)[][] {
  return tb.rows.map((row, r) => row.map((cell, c) => {
    if (!cell || isCovered(tb, r, c) || spanOf(tb, r, c) > 1) return null;
    const max = lay.naturalCellWidth(t, tb, r, c);
    const pad = max - lay.naturalWidth(t, cell.runs, cell.paras);
    // the pieces a line may break between, as the layout breaks a document's lines (after spaces
    // and hyphens, either side of a picture), each paragraph of the cell on its own
    const text = rt.plainText(cell.runs);
    let min = 0, from = 0;
    for (const line of text.split('\n')) {
      const around = new Set<number>();
      for (let i = 0; i < line.length; i++) if (line[i] === OBJECT_CHAR) around.add(i);
      let at = 0;
      for (const end of breakPoints(line, around, true)) {
        const piece = line.slice(at, end).replace(/\s+$/, '');
        if (piece) {
          const runs = rt.sliceRuns(cell.runs, from + at, from + at + piece.length);
          min = Math.max(min, lay.naturalWidth(t, runs, undefined) + pad);
        }
        at = end;
      }
      from += line.length + 1;
    }
    return { min: Math.min(min, max), max };
  }));
}

let measurer: DocLayouter | null = null;

/** cellWidthRanges with the document's own measuring (what the SI compiles use: CompileHost.cellWidths). */
export function measuredCellWidths(t: DocText, tb: TableData): (CellWidthRange | null)[][] {
  measurer ??= new DocLayouter({ measure: docMeasure, drawingSize: (c, s) => figures.size(c, s) });
  // (fonts may have loaded since the last table: measured afresh)
  measurer.clear();
  return cellWidthRanges(measurer, t, tb);
}
