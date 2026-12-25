// The text of a table cell, text box or note under a point of the page, as laid out there: for the links
// and compound numbers in it (the document's own text is laid out as one, in the page's places).

import type { TextRun } from '../model';
import type { TextLayout } from '../text/layout';
import { rowSpanOf, spanOf } from '../table';
import { turnOf } from './arrange';
import { boxTextTop, type DocLayout } from './doc-layout';
import { BOX_PAD, type DocText } from './document';

/** Laid-out text, its runs, the point in its own places, and the note, text box or table (of the document's objects) it is in. */
export interface TextUnder { id: number; lay: TextLayout; runs: TextRun[]; x: number; y: number }

/** The texts under a point, the topmost first: of notes, text boxes (not turned ones) and table cells, an inner one before the one it is in. */
export function textsUnder(t: DocText, lay: DocLayout, p: { x: number; y: number }): TextUnder[] {
  // (a text box behind the text is under the tables too)
  const boxes: TextUnder[] = [], behind: TextUnder[] = [], cells: (TextUnder & { depth: number })[] = [];
  for (const o of lay.objects) {
    const obj = t.objects[o.id];
    if (p.x < o.x || p.x > o.x + o.w || p.y < o.y || p.y > o.y + o.h) continue;
    if (obj?.kind === 'note') {
      const n = lay.notes.get(o.id);
      if (n) boxes.unshift({ id: o.id, lay: n.lay, runs: obj.runs, x: p.x, y: p.y });
    } else if (obj?.kind === 'textbox' && !turnOf(obj)) {
      const bl = lay.boxes.get(o.id);
      if (bl) (o.wrap === 'behind' ? behind : boxes).unshift({ id: o.id, lay: bl, runs: obj.runs, x: p.x - o.x - BOX_PAD.x, y: p.y - boxTextTop(obj, o, bl) });
    }
  }
  for (const [id, tb] of lay.tables) {
    const obj = t.objects[id];
    if (obj?.kind !== 'table') continue;
    tb.rows.forEach((at, r) => {
      // (its own cells only where the point can be in one: this runs at each move of the pointer)
      if (p.y < at.y || p.x < at.x || p.x > at.x + tb.xs[tb.xs.length - 1]) return;
      tb.cells[r]?.forEach((cl, c) => {
        const cell = obj.table.rows[r]?.[c], pad = tb.pads[r]?.[c];
        if (!cl || !cell || !pad) return;
        const x = p.x - at.x - tb.xs[c], y = p.y - at.y;
        if (x < 0 || y < 0 || x > tb.xs[c + spanOf(obj.table, r, c)] - tb.xs[c] || y > tb.hs.slice(r, r + rowSpanOf(obj.table, r, c)).reduce((a, b) => a + b, 0)) return;
        cells.push({ id, lay: cl, runs: cell.runs, x: x - pad.left, y: y - pad.top - tb.drop[r][c] + cl.box.y1, depth: tb.depth });
      });
    });
  }
  return [...boxes, ...cells.sort((a, b) => b.depth - a.depth), ...behind];
}
