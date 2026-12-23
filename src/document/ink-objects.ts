// Ink on a document's pages (the Draw tab): each line is a shape in front of the text whose id holds
// its points (design/ink.ts), placed from the edges of its page, so it stays where it was drawn when
// the text moves, as Word's ink does. (A highlight on the text itself is the text's own formatting.)

import type { Rect, Vec } from '../geom';
import type { Contents, Shape } from '../model';
import * as rt from '../richtext';
import { inkColor, inkLine, inkShape, inkTag, inkWidthPatch, pageInkClear, pagePenField, pagePenOf, type InkLook, type InkPen, type Stroke } from '../design/ink';
import { isInkId } from '../design/geo';
import { lastStart } from '../text/paragraphs';
import { floatOf, nextObjectId, objectOffsets, objectRun, type DocObject, type DocText, type Float } from './document';
import type { DocLayout, PageBox } from './doc-layout';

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
  return { pen: pagePenOf(o), look: { color: inkColor(o.fill), width: inkObjectLine(o, { x: 0, y: 0, w: o.w, h: o.h ?? 0 }).width, transparency } };
}

/** A document with its caret, as a change to it takes it along. */
export interface WithCaret { t: DocText; anchor: number; focus: number }

const without = (d: WithCaret, ids: ReadonlySet<number>): WithCaret => {
  const at = objectOffsets(d.t.runs), gone = [...ids].flatMap((id) => at.get(id) ?? []);
  const kept = (caret: number) => caret - gone.filter((o) => o < caret).length;
  return { t: { ...d.t, runs: rt.normalizeRuns(d.t.runs.filter((r) => r.obj === undefined || !ids.has(r.obj))) }, anchor: kept(d.anchor), focus: kept(d.focus) };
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

/** Where ink is anchored: a place in the text, and the page that place is on (-1: a new paragraph at the end). */
interface Anchor { at: number; page: number }

/**
 * Finds where in the text ink on a page is anchored: the start of the last paragraph to begin on that
 * page above the ink, else of the page's first; on a page with only the middle of a paragraph, its first
 * line. A table, a table of contents or a list of references is its paragraph's only character and stays
 * so: ink over it is anchored in the text near it, on another page when this one has none. A `drawing` is
 * laid out from the page its paragraph begins on, whichever of its lines it is anchored in.
 */
function anchors(t: DocText, lay: DocLayout): (page: number, y: number, drawing: boolean) => Anchor {
  const text = rt.plainText(t.runs), starts = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  const paraOf = (at: number) => lastStart(starts, at);
  // (a figure in the text with words beside it is part of a line, which an anchor leaves as it is)
  const alone = new Set<number>(), words = new Set<number>();
  let at = 0;
  for (const r of t.runs) {
    if (r.obj === undefined) { let p = paraOf(at); for (const part of r.text.split('\n')) { if (part) words.add(p); p++; } } else if (!floatOf(t.objects[r.obj])) alone.add(paraOf(at));
    at += r.text.length;
  }
  const open = (p: number) => !alone.has(p) || words.has(p);
  return (page, y, drawing) => {
    let to = -1, first = -1, before = -1, after = -1;
    lay.paraTops.forEach((q, i) => {
      if (!open(i)) return;
      if (q.page < page) before = i;
      else if (q.page > page) { if (after < 0) after = i; } else {
        if (first < 0) first = i;
        if (q.y <= y + 0.5 && (to < 0 || q.y >= lay.paraTops[to].y)) to = i;
      }
    });
    if (first >= 0) return { at: starts[to >= 0 ? to : first], page };
    // (before its second word: at its very start, the anchor could end the line above, on the page before)
    const lines = lay.pages[page], line = lay.text.lines[lines.first];
    if (line && lines.first < lines.end && open(paraOf(line.start))) {
      const word = text.indexOf(' ', line.start) + 1;
      // (never between the two halves of one character, as an emoji is kept)
      const next = /^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(text.slice(line.start, line.start + 2)) ? 2 : 1;
      return { at: word > line.start && word < line.end ? word : Math.min(line.start + next, line.end), page: drawing ? lay.paraTops[paraOf(line.start)].page : page };
    }
    const near = before >= 0 ? before : after;
    return near >= 0 ? { at: starts[near], page: lay.paraTops[near].page } : { at: text.length, page: -1 };
  };
}

/** Puts lines of ink on the pages laid out in `lay`, those already there taken from where they were. */
function put(d: WithCaret, lay: DocLayout, items: { id: number; o: InkObject | Extract<DocObject, { kind: 'drawing' }>; box: Rect; float: Partial<Float> }[]): WithCaret {
  const was = objectOffsets(d.t.runs), had = items.flatMap((i) => was.get(i.id) ?? []).sort((a, b) => a - b);
  const objects: Record<number, DocObject> = { ...d.t.objects }, anchorOf = anchors(d.t, lay);
  const left = without(d, new Set(items.map((i) => i.id)));
  let { anchor, focus, t } = left;
  const own = new Map([...objectOffsets(t.runs)].map(([k, v]) => [v, k]));
  const at = new Map<number, number[]>();
  let added = false;
  const pageOf = (box: Rect) => pageAt(lay, (box.y1 + box.y2) / 2);
  // (the lines of one ink object of Word's go in one place in the text while they are on one page, so they stay that object)
  const keyOf = (o: (typeof items)[number]['o']) => (o.kind === 'drawing' ? undefined : inkTag(o.geo)?.key);
  const together = new Map<string, { page: PageBox; top: number } | null>();
  for (const { o, box } of items) {
    const key = keyOf(o), page = pageOf(box), had = key === undefined ? null : together.get(key);
    if (key !== undefined && had !== null) together.set(key, had && had.page !== page ? null : { page, top: Math.min(had?.top ?? Infinity, box.y1) });
  }
  for (const { id, o, box, float } of items) {
    const w = rd(box.x2 - box.x1), h = rd(box.y2 - box.y1), page = pageOf(box);
    let { at: place, page: on } = anchorOf(page.index, together.get(keyOf(o) ?? '')?.top ?? box.y1, o.kind === 'drawing'), y = box.y1 - page.top;
    if (on < 0) {
      // (nothing but tables: an empty paragraph after them)
      if (!added) t = { ...t, runs: [...t.runs, { text: '\n' }], paras: [...t.paras, {}] };
      added = true;
      place += 1;
      on = lay.pages.length - 1;
    }
    // (anchored on another page: so many page heights down or up from that one, DocLayout's placeInk)
    if (on < page.index) { y = Math.max(0, y); for (let p = on; p < page.index; p++) y += lay.pages[p].h; }
    else if (on > page.index) { y = Math.min(y, lay.pages[page.index].h - h); for (let p = page.index; p < on; p++) y -= lay.pages[p].h; }
    place -= had.filter((p) => p < place).length;
    // (after the figures already there, so new ink is in front of them)
    while (own.has(place) && floatOf(objects[own.get(place)!])) place++;
    at.set(place, [...(at.get(place) ?? []), id]);
    objects[id] = { ...o, ...(o.kind === 'drawing' ? {} : { w, h }), float: { ...float, wrap: float.wrap ?? 'front', xFrom: 'page', yFrom: 'page', x: rd(box.x1 - page.x), y: rd(y) } };
  }
  let runs = t.runs;
  for (const [place, ids] of [...at].sort((a, b) => b[0] - a[0])) {
    // (in the size of the text there, so it changes no line's height, but not in its tracked change or hidden text,
    // nor in its link, unless it is in the middle of one, which would be two links round it)
    const { font, size } = rt.typingStyle(runs, place, place, {});
    const [a, b] = place > 0 ? [rt.sliceRuns(runs, place - 1, place)[0]?.link, rt.sliceRuns(runs, place, place + 1)[0]?.link] : [];
    const link = a !== undefined && a === b ? { link: a } : {};
    runs = rt.replaceRange(runs, place, place, ids.map((id) => objectRun(id, { font, size, ...link })));
    if (anchor >= place) anchor += ids.length;
    if (focus >= place) focus += ids.length;
  }
  return { t: { ...t, runs, objects } as DocText, anchor, focus };
}

/** Strokes on the pages kept as ink there; null when none has a point. */
export function addInk(d: WithCaret, lay: DocLayout, ...strokes: Stroke[]): WithCaret | null {
  let id = nextObjectId(d.t);
  const items = strokes.flatMap((s) => {
    const sh = inkShape(s);
    if (!sh) return [];
    const o: InkObject = { kind: 'textbox', geo: sh.geo!, runs: [], w: 0, h: 0, fill: s.color, ...(sh.transparency ? { clear: sh.transparency } : {}), ...pagePenField(s.tool, sh.transparency), float: { wrap: 'front', x: 0, y: 0 } };
    return [{ id: id++, o, box: sh, float: {} }];
  });
  return items.length ? put(d, lay, items) : null;
}

/** Drawings in place of lines of ink (Convert Ink with AI), in front of the text, each with its corner at its box's, as ink is. */
export function drawingsForInk(d: WithCaret, lay: DocLayout, ink: number[], drawings: { contents: Contents; box: Rect }[]): WithCaret {
  // (placed first: the pages are laid out as they were with the ink)
  const id = nextObjectId(d.t);
  return removeInk(put(d, lay, drawings.map(({ contents, box }, i) => ({ id: id + i, o: { kind: 'drawing', contents }, box, float: {} }))), ink);
}

/** Things on the pages (by their boxes) by the page the middle of each is on. */
export function byPage<T extends { box: Rect }>(lay: DocLayout, things: T[]): { page: PageBox; things: T[] }[] {
  const out = new Map<PageBox, T[]>();
  for (const t of things) { const page = pageAt(lay, (t.box.y1 + t.box.y2) / 2), had = out.get(page); if (had) had.push(t); else out.set(page, [t]); }
  return [...out].map(([page, its]) => ({ page, things: its }));
}

/** A box moved, as little as it takes, so that it lies on a page; one larger than the page starts at its top left. */
export function ontoPage(box: Rect, page: PageBox): Rect {
  const by = (a: number, b: number, lo: number, hi: number) => (a < lo || b - a > hi - lo ? lo - a : b > hi ? hi - b : 0);
  const dx = by(box.x1, box.x2, page.x, page.x + page.w), dy = by(box.y1, box.y2, page.top, page.top + page.h);
  return { x1: box.x1 + dx, y1: box.y1 + dy, x2: box.x2 + dx, y2: box.y2 + dy };
}

/** Lines of ink moved over the pages, each kept on the page it is now on. */
export function moveInk(d: WithCaret, lay: DocLayout, ids: number[], dx: number, dy: number): WithCaret {
  const which = new Set(ids);
  const items = lay.objects.flatMap((p) => {
    const o = d.t.objects[p.id];
    if (!which.has(p.id) || !isInkObject(o)) return [];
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
    const next: InkObject = patch.transparency === undefined ? { ...o } : pageInkClear(o, patch.transparency);
    if (patch.color) next.fill = patch.color;
    if (patch.width) {
      const p = inkWidthPatch(asShape(o, { x: 0, y: 0, w: o.w, h: o.h ?? 0 }), patch.width);
      if (p.geo) Object.assign(next, { geo: p.geo, w: rd(p.x2! - p.x1!), h: rd(p.y2! - p.y1!), float: { ...o.float, x: rd(o.float.x + p.x1!), y: rd(o.float.y + p.y1!) } });
    }
    objects[id] = next;
  }
  return { ...t, objects } as DocText;
}
