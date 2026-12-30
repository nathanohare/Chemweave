// The borders between a table's columns in a document, dragged to make the columns wider or
// narrower: which border is under the pointer, how far it goes, and the columns after the drag.

import type { DocLayout } from '../document/doc-layout';
import type { DocText } from '../document/document';
import type { TableData } from '../model';
import { coveringCell } from '../table';

/** A border of a table: the right edge of column `c`, and where it is across the page. */
export interface ColumnEdge { id: number; c: number; x: number }

/** The narrowest a border can be dragged to make a column, in points: room for a letter or two between the cell's margins. */
export const NARROWEST = 18;

/**
 * The column border within `near` points of a place (a table in a cell before the one holding it,
 * when both are as near); column -1 for the table's left edge. Not where the border runs through a
 * merged cell; and never more than a quarter into a narrow column, whose text can then still be clicked.
 */
export function columnEdgeAt(lay: DocLayout, objects: DocText['objects'], p: { x: number; y: number }, near: number): ColumnEdge | null {
  let best: (ColumnEdge & { off: number; depth: number }) | null = null;
  for (const [id, tb] of lay.tables) {
    const o = objects[id];
    if (o?.kind !== 'table') continue;
    const r = tb.rows.findIndex((row, i) => p.y >= row.y && p.y <= row.y + tb.hs[i]);
    if (r < 0) continue;
    for (let c = -1; c + 1 < tb.xs.length; c++) {
      const x = tb.rows[r].x + tb.xs[c + 1], off = Math.abs(p.x - x), left = c < 0;
      const w = p.x <= x ? (c < 0 ? Infinity : tb.xs[c + 1] - tb.xs[c]) : c + 2 < tb.xs.length ? tb.xs[c + 2] - tb.xs[c + 1] : Infinity;
      if (off > Math.min(near, w / 4)) continue;
      // (a table's left edge only where no border between columns or right edge is as well: a table in a cell starts close to the cell's own border)
      if (best && (left !== best.c < 0 ? left : off > best.off || (off === best.off && tb.depth <= best.depth))) continue;
      if (left) { best = { id, c, x, off, depth: tb.depth }; continue; }
      const a = coveringCell(o.table, r, c), b = coveringCell(o.table, r, c + 1);
      if (c + 2 < tb.xs.length && a.r === b.r && a.c === b.c) continue;
      best = { id, c, x, off, depth: tb.depth };
    }
  }
  return best && { id: best.id, c: best.c, x: best.x };
}

/** How far a border can be dragged left and right: the columns beside it keep a least width, and the table's right edge stays within `room`, its left one (`indent` from the margin) no more than `out` past the margin, as a table can stand in it. */
export function columnReach(t: TableData, c: number, room: number, indent = 0, out = 0): [number, number] {
  const least = (w: number) => Math.max(0, w - Math.min(w, NARROWEST));
  if (c < 0) return [-Math.max(0, indent + out), least(t.cols[0])];
  const last = c + 1 >= t.cols.length;
  return [-least(t.cols[c]), last ? Math.max(0, room - t.cols.reduce((a, b) => a + b, 0)) : least(t.cols[c + 1])];
}

/** The columns with a border moved by `dx`: the two beside it share the change; the table's right or left edge changes the column at it. */
export function withEdgeMoved(cols: number[], c: number, dx: number): number[] {
  const round = (w: number) => Math.round(w * 100) / 100;
  if (c < 0) return cols.map((x, i) => (i ? x : round(x - dx)));
  const w = round(cols[c] + dx), by = w - cols[c];
  return cols.map((x, i) => (i === c ? w : i === c + 1 ? round(x - by) : x));
}
