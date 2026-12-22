// Ink on a document's pages (the Draw tab): each line is a shape in front of the text whose id holds
// its points (design/ink.ts), placed from the edges of its page, so it stays where it was drawn when
// the text moves, as Word's ink does. (A highlight on the text itself is the text's own formatting.)

import type { Rect, Vec } from '../geom';
import type { Shape } from '../model';
import * as rt from '../richtext';
import { inkLine, inkShape, inkWidthPatch, type InkLook, type InkPen, type Stroke } from '../design/ink';
import { isInkId } from '../design/geo';
import { floatOf, nextObjectId, objectOffsets, objectRun, type DocObject, type DocText, type Float } from './document';
import type { DocLayout, PageBox } from './doc-layout';
import { paraRange } from '../text/paragraphs';

export type InkObject = Extract<DocObject, { kind: 'textbox' }> & { geo: string };

/** Whether an object of a document is a line of ink. */
export const isInkObject = (o: DocObject | undefined): o is InkObject => o?.kind === 'textbox' && isInkId(o.geo);

const rd = (x: number) => Math.round(x * 100) / 100;
type Box = { x: number; y: number; w: number; h: number };
const asShape = (o: InkObject, at: Box): Shape => ({ id: 0, kind: 'geo', geo: o.geo, x1: at.x, y1: at.y, x2: at.x + at.w, y2: at.y + at.h, filled: true, fillColor: o.fill } as Shape);

/** A line of ink's points and width where it is placed. */
export function inkObjectLine(o: InkObject, at: Box): { width: number; pts: Vec[] } {
  const had = drawn.get(o);
  if (had && had.x === at.x && had.y === at.y && had.w === at.w && had.h === at.h) return had.line;
  const line = inkLine(asShape(o, at))!;
  drawn.set(o, { x: at.x, y: at.y, w: at.w, h: at.h, line });
  return line;
}
/** The lines worked out (every one is drawn again as the page scrolls, and looked at as the eraser moves). */
const drawn = new WeakMap<InkObject, Box & { line: { width: number; pts: Vec[] } }>();

/** The lines of ink on the pages, as laid out. */
export function inkOnPages(t: DocText, lay: DocLayout): { id: number; pts: Vec[]; width: number }[] {
  return lay.objects.flatMap((p) => {
    const o = t.objects[p.id];
    return isInkObject(o) && !o.float.hidden ? [{ id: p.id, ...inkObjectLine(o, p) }] : [];
  });
}

/** How a line of ink looks, and the pen it was drawn with. */
export function inkObjectLook(o: InkObject): { pen: InkPen; look: InkLook } {
  const transparency = o.clear ?? 0;
  return { pen: transparency ? 'highlighter' : 'pen', look: { color: (o.fill ?? '#000000').toLowerCase(), width: inkObjectLine(o, { x: 0, y: 0, w: o.w, h: o.h ?? 0 }).width, transparency } };
}

/** A document with its caret, as a change to it takes it along. */
export interface WithCaret { t: DocText; anchor: number; focus: number }

const without = (d: WithCaret, ids: ReadonlySet<number>): WithCaret => {
  let { anchor, focus } = d, runs = d.t.runs;
  const at = objectOffsets(runs);
  for (const o of [...ids].flatMap((id) => at.get(id) ?? []).sort((a, b) => b - a)) {
    runs = rt.replaceRange(runs, o, o + 1, []);
    if (anchor > o) anchor--;
    if (focus > o) focus--;
  }
  return { t: { ...d.t, runs }, anchor, focus };
};

/** Lines of ink taken off the pages. */
export function removeInk(d: WithCaret, ids: number[]): WithCaret {
  const there = new Set(ids.filter((id) => isInkObject(d.t.objects[id])));
  const out = without(d, there);
  return { ...out, t: { ...out.t, objects: Object.fromEntries(Object.entries(out.t.objects).filter(([id]) => !there.has(Number(id)))) } as DocText };
}

/** The page a place on the pages is on (the last whose top is above it). */
function pageAt(lay: DocLayout, y: number): PageBox {
  let page = lay.pages[0];
  for (const p of lay.pages) if (p.top <= y) page = p;
  return page;
}

/**
 * Where in the text ink on `page` is anchored: the start of the last paragraph to begin on that page
 * above the ink, else of the page's first; on a page with only the middle of a paragraph, its first line.
 */
function anchorFor(lay: DocLayout, text: string, page: number, y: number): number {
  let to = -1, first = -1;
  lay.paraTops.forEach((q, i) => {
    if (q.page !== page) return;
    if (first < 0) first = i;
    if (q.y <= y + 0.5 && (to < 0 || q.y >= lay.paraTops[to].y)) to = i;
  });
  if (first >= 0) return paraRange(text, to >= 0 ? to : first).start;
  // (before its second word: at its very start, the anchor could end the line above, on the page before)
  const line = lay.text.lines[lay.pages[page].first];
  if (!line) return text.length;
  const word = text.indexOf(' ', line.start) + 1;
  return word > line.start && word < line.end ? word : Math.min(line.start + 1, line.end);
}

/** Puts lines of ink on the pages laid out in `lay`, those already there taken from where they were. */
function put(d: WithCaret, lay: DocLayout, items: { id: number; o: InkObject; box: Rect; float: Partial<Float> }[]): WithCaret {
  const text = rt.plainText(d.t.runs), was = objectOffsets(d.t.runs), had = items.flatMap((i) => was.get(i.id) ?? []);
  const objects: Record<number, DocObject> = { ...d.t.objects }, placed: number[] = [];
  const left = without(d, new Set(items.map((i) => i.id)));
  let { anchor, focus } = left, runs = left.t.runs;
  for (const { id, o, box, float } of items) {
    const w = rd(box.x2 - box.x1), h = rd(box.y2 - box.y1), page = pageAt(lay, (box.y1 + box.y2) / 2);
    // (less the ink taken out before it, and moved on by the ink already put in)
    const from = anchorFor(lay, text, page.index, box.y1);
    let at = from - had.filter((p) => p < from).length + placed.filter((p) => p <= from).length;
    // (after the figures already there, so new ink is in front of them)
    const own = new Map([...objectOffsets(runs)].map(([k, v]) => [v, k]));
    while (own.has(at) && floatOf(objects[own.get(at)!])) at++;
    placed.push(from);
    // (in the size of the text there, so it changes no line's height, but not in its link, tracked change or hidden text)
    const { font, size } = rt.typingStyle(runs, at, at, {});
    runs = rt.replaceRange(runs, at, at, [objectRun(id, { font, size })]);
    if (anchor >= at) anchor++;
    if (focus >= at) focus++;
    objects[id] = { ...o, w, h, float: { ...float, wrap: float.wrap ?? 'front', xFrom: 'page', yFrom: 'page', x: rd(box.x1 - page.x), y: rd(box.y1 - page.top) } };
  }
  return { t: { ...d.t, runs, objects } as DocText, anchor, focus };
}

/** A stroke drawn on the pages kept as ink there; null for one with no points. */
export function addInk(d: WithCaret, lay: DocLayout, s: Stroke): WithCaret | null {
  const sh = inkShape(s);
  if (!sh) return null;
  const o: InkObject = { kind: 'textbox', geo: sh.geo!, runs: [], w: 0, h: 0, fill: s.color, ...(sh.transparency ? { clear: sh.transparency } : {}), float: { wrap: 'front', x: 0, y: 0 } };
  return put(d, lay, [{ id: nextObjectId(d.t), o, box: sh, float: {} }]);
}

/** Lines of ink moved over the pages, each kept on the page it is now on. */
export function moveInk(d: WithCaret, lay: DocLayout, ids: number[], dx: number, dy: number): WithCaret {
  const items = lay.objects.flatMap((p) => {
    const o = d.t.objects[p.id];
    if (!ids.includes(p.id) || !isInkObject(o)) return [];
    const { align: _a, inline: _i, ...float } = o.float;
    return [{ id: p.id, o, float, box: { x1: p.x + dx, y1: p.y + dy, x2: p.x + p.w + dx, y2: p.y + p.h + dy } }];
  });
  return items.length ? put(d, lay, items) : d;
}

/** Lines of ink in another color, thickness or transparency. */
export function recolorInk(t: DocText, ids: number[], patch: Partial<InkLook>): DocText {
  const objects: Record<number, DocObject> = { ...t.objects };
  for (const id of ids) {
    const o = objects[id];
    if (!isInkObject(o)) continue;
    const next: InkObject = { ...o };
    if (patch.color) next.fill = patch.color;
    if (patch.transparency !== undefined) { if (patch.transparency) next.clear = patch.transparency; else delete next.clear; }
    if (patch.width) {
      const p = inkWidthPatch(asShape(o, { x: 0, y: 0, w: o.w, h: o.h ?? 0 }), patch.width);
      if (p.geo) Object.assign(next, { geo: p.geo, w: rd(p.x2! - p.x1!), h: rd(p.y2! - p.y1!), float: { ...o.float, x: rd(o.float.x + p.x1!), y: rd(o.float.y + p.y1!) } });
    }
    objects[id] = next;
  }
  return { ...t, objects } as DocText;
}
