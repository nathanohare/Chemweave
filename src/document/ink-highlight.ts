// The Highlighter's Snap to Text in a document: the text a stroke was drawn over, on the pages, in
// text boxes and notes and in tables' cells, takes the color as its highlighting, which then moves
// with the text and is saved as Word's own.

import { cellsUnder, textUnder, type InkCell, type InkText } from '../design/ink-snap';
import type { Vec } from '../geom';
import type { TextRun } from '../model';
import * as rt from '../richtext';
import { coveringCell, partRuns, setPart } from '../table';
import { boxTextTop, type DocLayout } from './doc-layout';
import { BOX_PAD, type DocObject, type DocText } from './document';
import { trackFormatting, trackingFormatting } from './revisions';
import { cellMargins } from './table-styles';

/** The document with the text under a stroke highlighted (while changes are tracked, as `who`'s); null where it is over none. */
export function highlightUnder(t: DocText, lay: DocLayout, stroke: Vec[], color: string, who: { author: string; date: string } | null): DocText | null {
  const colored = (runs: TextRun[], { start, end }: InkText) => {
    const got = rt.applyStyle(runs, start, end, { highlight: color });
    return who && trackingFormatting() ? trackFormatting(runs, got, start, end, who) : got;
  };
  const withObject = (id: number, o: DocObject): DocText => ({ ...t, objects: { ...t.objects, [id]: o } });

  // a table's cells first: the table is one character of the text round it (a table in a cell before the one it is in)
  const cells = new Map<string, InkCell & { id: number; r: number; c: number }>();
  const tables = [...lay.tables].filter(([id]) => t.objects[id]?.kind === 'table').sort((a, b) => b[1].depth - a[1].depth);
  const got = cellsUnder(stroke, (p) => {
    for (const [id, tb] of tables) {
      const o = t.objects[id], W = tb.xs[tb.xs.length - 1];
      if (o?.kind !== 'table') continue;
      const r = tb.rows.findIndex((at, i) => p.x >= at.x && p.x <= at.x + W && p.y >= at.y && p.y <= at.y + tb.hs[i]);
      if (r < 0) continue;
      let c = 0;
      while (c < tb.xs.length - 2 && p.x > tb.rows[r].x + tb.xs[c + 1]) c++; // bounded: by the table's columns
      const own = coveringCell(o.table, r, c), key = `${id}.${own.r}.${own.c}`, text = tb.cells[own.r]?.[own.c], at = tb.rows[own.r];
      if (!text || !at) return null;
      if (!cells.has(key)) {
        const m = cellMargins(o.table, own.r, own.c);
        cells.set(key, { id, ...own, lay: text, x: at.x + tb.xs[own.c] + m.left, y: at.y + m.top + (tb.drop[own.r]?.[own.c] ?? 0) - text.box.y1 });
      }
      return cells.get(key)!;
    }
    return null;
  });
  if (got) {
    const objects = { ...t.objects };
    for (const { cell: { id, r, c }, t: on } of got) {
      const o = objects[id];
      if (o?.kind !== 'table') continue;
      const was = partRuns(o.table, { r, c });
      objects[id] = { ...o, table: setPart(o.table, { r, c }, { runs: colored(was.runs, on), paras: was.paras }) };
    }
    return { ...t, objects };
  }

  let best: { on: InkText; make: () => DocText } | null = null;
  const take = (on: InkText | null, make: (on: InkText) => DocText) => { if (on && on.share >= (best?.on.share ?? 0)) best = { on, make: () => make(on) }; };
  take(textUnder(lay.text, stroke), (on) => ({ ...t, runs: colored(t.runs, on) }));
  for (const [id, n] of lay.notes) {
    const o = t.objects[id];
    if (o?.kind === 'note') take(textUnder(n.lay, stroke), (on) => withObject(id, { ...o, runs: colored(o.runs, on) }));
  }
  // (a text box is over the text)
  for (const at of lay.objects) {
    const o = t.objects[at.id], text = lay.boxes.get(at.id);
    if (o?.kind !== 'textbox' || !text || !o.runs.length) continue;
    const x = at.x + BOX_PAD.x, y = boxTextTop(o, at, text);
    take(textUnder(text, stroke.map((p) => ({ x: p.x - x, y: p.y - y }))), (on) => withObject(at.id, { ...o, runs: colored(o.runs, on) }));
  }
  return (best as { make: () => DocText } | null)?.make() ?? null;
}
