// The Highlighter's Snap to Text in a document: the text a stroke was drawn over, on the pages, in
// text boxes and notes and in tables' cells, takes the color as its highlighting, which then moves
// with the text and is saved as Word's own.

import { onText, textsUnder, type InkPlace, type InkText } from '../design/ink-snap';
import type { Vec } from '../geom';
import type { TextRun } from '../model';
import * as rt from '../richtext';
import { coveringCell, partRuns, setPart } from '../table';
import { turnOf } from './arrange';
import { boxTextTop, type DocLayout } from './doc-layout';
import { BOX_PAD, type DocObject, type DocText } from './document';
import { isInkObject } from './ink-objects';
import { trackFormatting, trackingFormatting } from './revisions';
import { cellMargins } from './table-styles';

/** The document with the text under a stroke highlighted (while changes are tracked, as `who`'s); null where it is over none. */
export function highlightUnder(t: DocText, lay: DocLayout, stroke: Vec[], color: string, who: { author: string; date: string } | null): DocText | null {
  const colored = (runs: TextRun[], { spans }: InkText) => {
    let got = runs;
    for (const [start, end] of spans) {
      const next = rt.applyStyle(got, start, end, { highlight: color });
      got = who && trackingFormatting() ? trackFormatting(got, next, start, end, who) : next;
    }
    return got;
  };
  type Place = InkPlace & { put: (t: DocText, on: InkText) => DocText };
  const same = (p: Vec) => p;
  const withObject = (d: DocText, id: number, o: DocObject): DocText => ({ ...d, objects: { ...d.objects, [id]: o } });

  // the body and the notes: a point is on them where it is on one of their lines
  const flat: Place[] = [{ lay: lay.text, to: same, put: (d, on) => ({ ...d, runs: colored(d.runs, on) }) }];
  for (const [id, n] of lay.notes) flat.push({ lay: n.lay, to: same, put: (d, on) => { const o = d.objects[id]; return o?.kind === 'note' ? withObject(d, id, { ...o, runs: colored(o.runs, on) }) : d; } });
  const lines = flat.map((place) => ({ place, on: onText(place, stroke) }));

  // what floats or sits in the text, front to back: a text box's words, or something with no words to color (a picture, a chart)
  const boxes = lay.objects.filter((at) => { const o = t.objects[at.id]; return o && o.kind !== 'table' && o.kind !== 'note' && !isInkObject(o); }).reverse();
  const words = new Map<number, Place | null>();
  // (a turned figure where it is drawn: the point turned back about its middle)
  const within = (b: (typeof boxes)[number], p: Vec) => {
    const a = (-(turnOf(t.objects[b.id])?.rot ?? 0) * Math.PI) / 180, dx = p.x - b.x - b.w / 2, dy = p.y - b.y - b.h / 2;
    return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= b.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= b.h / 2;
  };
  const boxAt = (p: Vec, behind: boolean): Place | null | undefined => {
    const at = boxes.find((b) => (b.wrap === 'behind') === behind && within(b, p));
    if (!at) return undefined;
    if (!words.has(at.id)) {
      const o = t.objects[at.id], text = lay.boxes.get(at.id);
      const x = at.x + BOX_PAD.x, y = o?.kind === 'textbox' && text ? boxTextTop(o, at, text) : 0;
      words.set(at.id, o?.kind === 'textbox' && text && o.runs.length
        ? { lay: text, to: (q) => ({ x: q.x - x, y: q.y - y }), put: (d, on) => { const was = d.objects[at.id]; return was?.kind === 'textbox' ? withObject(d, at.id, { ...was, runs: colored(was.runs, on) }) : d; } }
        : null);
    }
    return words.get(at.id);
  };

  // a table's cells (a table in a cell before the one it is in)
  const cells = new Map<string, Place>();
  const tables = [...lay.tables].filter(([id]) => t.objects[id]?.kind === 'table').sort((a, b) => b[1].depth - a[1].depth);
  const cellAt = (p: Vec): Place | null | undefined => {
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
        const m = cellMargins(o.table, own.r, own.c), x = at.x + tb.xs[own.c] + m.left, y = at.y + m.top + (tb.drop[own.r]?.[own.c] ?? 0) - text.box.y1;
        cells.set(key, { lay: text, to: (q) => ({ x: q.x - x, y: q.y - y }), cell: true, put: (d, on) => {
          const was = d.objects[id];
          if (was?.kind !== 'table') return d;
          const part = partRuns(was.table, own);
          return withObject(d, id, { ...was, table: setPart(was.table, own, { runs: colored(part.runs, on), paras: part.paras }) });
        } });
      }
      return cells.get(key)!;
    }
    return undefined;
  };

  const got = textsUnder(stroke, (p) => {
    const front = boxAt(p, false);
    if (front !== undefined) return front;
    const cell = cellAt(p);
    if (cell !== undefined) return cell;
    return lines.find(({ on }) => on(p))?.place ?? boxAt(p, true) ?? null;
  });
  return got ? got.reduce((d, { place, t: on }) => place.put(d, on), t) : null;
}
