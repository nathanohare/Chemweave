// File > Print > Pure Black and White: what would be lost against what is under it. The colors are
// changed one at a time (print-color.ts), which can put black words on a fill that also became
// black, or leave white words on a fill that became white. Here, with the page laid out, each fill
// under black words is made white with a black outline (as PowerPoint prints fills), and white words
// left on white are made black. Then the bonds, arrows and symbols (marked data-ink, render/svg.ts)
// are drawn again in the other color, seen only where their own is lost (overlay, below): white where
// they cross a dark shape, a thick dark outline or the dark part of a picture, black beside it.
// Marks never change a fill, so nothing beside them does either.

import { clipName } from '../render/svg';
import { unionRect } from '../objects';

export interface InkBox { x1: number; y1: number; x2: number; y2: number }
/** A fill on the page, in the order painted; 'other': a picture, whose words are left as they are. */
export interface InkFill extends InkBox { order: number; ink: 'black' | 'white' | 'other'; /** Itself a bond, arrow or symbol: made white only for words wholly on it (the number in a mark), never for ones across it. */ mark?: boolean }
export interface InkText extends InkBox { order: number; white: boolean }

/** How many strips across a page its fills are sorted into. */
const STRIPS = 200;

/**
 * The fills to make white and the words to make black (as positions in the lists). `covers` says
 * whether a fill whose box holds the words' middle is really there (a shape isn't its whole box).
 */
export function inkFixes(fills: readonly InkFill[], texts: readonly InkText[], covers: (fill: number, x: number, y: number) => boolean = () => true): { whiten: Set<number>; blacken: Set<number> } {
  const whiten = new Set<number>(), blacken = new Set<number>();
  if (!fills.length || !texts.length) { texts.forEach((t, k) => { if (t.white) blacken.add(k); }); return { whiten, blacken }; }
  // (the fills by the strips of the page they reach, so the words of a sheet aren't each compared with every cell's fill)
  let top = Infinity, bottom = -Infinity;
  for (const f of fills) { top = Math.min(top, f.y1); bottom = Math.max(bottom, f.y2); }
  const strips: number[][] = Array.from({ length: STRIPS }, () => []);
  const stripOf = (y: number) => Math.max(0, Math.min(STRIPS - 1, Math.floor(((y - top) / (bottom - top || 1)) * STRIPS) || 0));
  fills.forEach((f, i) => { for (let s = stripOf(f.y1), last = stripOf(f.y2); s <= last; s++) strips[s].push(i); });
  const under = texts.map((t) => {
    const x = (t.x1 + t.x2) / 2, y = (t.y1 + t.y2) / 2, tall = (t.y2 - t.y1) * 0.6;
    const out: number[] = [];
    // (topmost first; one much lower than the words are tall is a line or a mark, not what they are on)
    const here = strips[stripOf(y)];
    for (let j = here.length - 1; j >= 0; j--) {
      const i = here[j], f = fills[i];
      if (f.order > t.order || x < f.x1 || x > f.x2 || y < f.y1 || y > f.y2 || f.y2 - f.y1 < tall) continue;
      // (a white number a little wider than the mark it is on, 100 in its diamond, is still on it)
      if (f.mark && (t.white ? !holds(f, t) : t.x1 < f.x1 || t.x2 > f.x2)) continue;
      if (!covers(i, x, y)) continue;
      out.push(i);
      if (f.ink !== 'black') break;
    }
    return out;
  });
  texts.forEach((t, k) => { if (!t.white) for (const i of under[k]) if (fills[i].ink === 'black') whiten.add(i); });
  texts.forEach((t, k) => {
    if (!t.white) return;
    const top = under[k][0];
    if (top === undefined || (fills[top].ink !== 'other' && (fills[top].ink === 'white' || whiten.has(top)))) blacken.add(k);
  });
  return { whiten, blacken };
}

type Ink = 'black' | 'white' | null;
/** A computed color as black, white, or neither (none, see-through). */
function inkOf(css: string): Ink {
  const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(css);
  if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
  const v = Math.max(Number(m[1]), Number(m[2]), Number(m[3]));
  return v < 100 ? 'black' : v > 200 ? 'white' : null;
}

const SHAPES = 'path, rect, polygon, circle, ellipse';
const SVG = 'http://www.w3.org/2000/svg';

/** A line or a bar thinner than this (CSS pixels) is no ground: a bond crossing a thin outline or a rule isn't cut by it. */
const THIN = 4;
/** The most work done on one page, so a drawing of any size is quickly made: shapes compared, letters written, and letters of paths looked through. What is past it prints as it is. */
const MOST = { compared: 2e7, written: 5e6, layers: 60, split: 200, pieces: 300_000, pathLetters: 4e7 };

/** How dark a picture is, place by place: `cells` row by row, 0 clear, 1 light, 2 dark (print-pictures.ts makes it). `w`, `h`: how much of its element it covers, from the top left, when not all of it (1: all). */
export interface Tone { cols: number; rows: number; cells: ArrayLike<number>; w?: number; h?: number }

/** What a mark can be on, as printed: `dark` prints black, `tint` is a light color that prints white, `white` is white itself. */
type Look = 'dark' | 'tint' | 'white';
interface Ground extends InkBox { el: Element; /** plainBox of it, once asked. */ plain?: boolean; order: number; fill: Look | null; stroke: Look | null; tone?: Tone; mark?: boolean; /** The part of the page it is cut off outside (a slide in a handout). */ view: InkBox | null }

interface Mark { el: SVGGeometryElement; box: InkBox; order: number; white: boolean; /** The fill this is the outline of: not what it is on, or the half of the line inside would be cut from the half outside. */ own?: Element }

/** Fixes a page laid out in the window (already in black and white); true when something changed. `tones`: how dark each picture on it is, by the element that shows it. */
export function fixInk(page: HTMLElement, tones: ReadonlyMap<Element, Tone> = new Map()): boolean {
  const fills: InkFill[] = [], fillEls: Element[] = [], texts: InkText[] = [], textEls: (HTMLElement | SVGElement)[] = [];
  const marks: Mark[] = [], lines: Mark[] = [], grounds: Ground[] = [];
  // how see-through each element is, with those it is in (a parent comes before what is in it)
  const clear = new Map<Element, number>();
  // the part of the page an SVG shows (a slide in a handout: what runs off the slide isn't printed)
  const views = new Map<SVGSVGElement, InkBox | null>();
  const viewOf = (el: Element): InkBox | null => {
    const svg = el instanceof SVGElement ? el.ownerSVGElement : null;
    if (!svg) return null;
    let v = views.get(svg);
    if (v === undefined) {
      const out = viewOf(svg);
      v = getComputedStyle(svg).overflow === 'visible' ? out : meet(portOf(svg), out);
      views.set(svg, v);
    }
    return v;
  };
  let order = 0;
  for (const el of page.querySelectorAll<HTMLElement | SVGElement>('*')) {
    order++;
    const svg = el instanceof SVGElement;
    if (svg && el.closest('defs, clipPath, mask, pattern, marker')) continue;
    const cs = getComputedStyle(el);
    const seen = (clear.get(el.parentElement!) ?? 1) * alphaOf(cs.opacity);
    clear.set(el, seen);
    const mark = svg && el.getAttribute('data-ink') === '1', line = svg && el.getAttribute('data-ink') === 'line';
    const boxed = () => {
      const r = el.getBoundingClientRect();
      return meet({ x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }, viewOf(el));
    };
    const picture = el.matches('img, image');
    if (picture || (svg ? el.matches(SHAPES) : true)) {
      const paint = svg ? cs.fill : cs.backgroundColor;
      // (a gradient's colors are each black or white by now: words on one can't be counted on to show)
      const ink = picture ? 'other' : svg && paint.startsWith('url(') ? 'black' : inkOf(paint);
      if (ink && (picture || seen * (svg ? alphaOf(cs.fillOpacity) : 1) >= 0.5)) {
        const b = boxed();
        if (b.x2 > b.x1 && b.y2 > b.y1) { fills.push({ order, ink, mark, ...b }); fillEls.push(el); }
      }
    }
    const ground = groundOf(el, cs, seen, svg && !picture, order, mark, tones.get(el));
    if (ground && (ground.fill || ground.stroke || ground.tone)) {
      const b = boxed(), wide = ground.stroke ? ground.wide / 2 : 0;
      const g = { ...ground, view: viewOf(el), x1: b.x1 - wide, y1: b.y1 - wide, x2: b.x2 + wide, y2: b.y2 + wide };
      // (a gradient's bands are thin, and one shape together)
      if (mark || el.hasAttribute('data-band') || Math.min(g.x2 - g.x1, g.y2 - g.y1) >= THIN) grounds.push(g);
    }
    if (mark && el instanceof SVGGeometryElement) {
      const byFill = inkOf(cs.fill), ink = byFill ?? inkOf(cs.stroke);
      if (ink && seen * alphaOf(byFill ? cs.fillOpacity : cs.strokeOpacity) > 0.05) marks.push({ el, box: boxed(), order, white: ink === 'white' });
    } else if (line && el instanceof SVGGeometryElement) {
      const ink = inkOf(cs.stroke), before = shapeBefore(el), own = before && el.getAttribute('d') && before.getAttribute('d') === el.getAttribute('d') ? before : undefined;
      if (ink && seen * alphaOf(cs.strokeOpacity) > 0.05) {
        const b = boxed(), m = matrixOf(el), wide = m ? ((parseFloat(cs.strokeWidth) || 0) * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))) / 2 : 0;
        lines.push({ el, box: { x1: b.x1 - wide, y1: b.y1 - wide, x2: b.x2 + wide, y2: b.y2 + wide }, order, white: ink === 'white', own });
      }
    } else if ([...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue ?? ''))) {
      const ink = inkOf(svg ? cs.fill : cs.color);
      const r = el.getBoundingClientRect();
      if (ink && r.width > 0) { texts.push({ order, white: ink === 'white', x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }); textEls.push(el); }
    }
  }
  // (the letters looked through count: one path can be all the wedges of a page, and there can be as many words)
  let letters = MOST.pathLetters;
  const covers = (i: number, x: number, y: number) => {
    const el = fillEls[i];
    if (!(el instanceof SVGGeometryElement) || !el.isPointInFill) return true;
    letters -= el.getAttribute('d')?.length ?? 1;
    return letters > 0 ? inFill(el, x, y) : !fills[i].mark;
  };
  // the marks with words on them, each a path of its own (the wedges of a page are one path, and only the one under the words is meant)
  const held = new Set<Element>();
  let splits = MOST.split, pieces = MOST.pieces;
  const marked = fills.some((f) => f.mark);
  for (const t of marked ? texts : []) {
    for (let i = fills.length - 1; i >= 0; i--) {
      const f = fills[i];
      if (!f.mark || f.order > t.order || !holds(f, t) || !covers(i, (t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2)) continue;
      const el = fillEls[i] as SVGGeometryElement;
      const many = el.getAttribute('d')?.match(/M/g)?.length ?? 1;
      if (many > 1) {
        pieces -= many;
        const own = splits-- > 0 && pieces > 0 ? takeOut(el, (t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2) : null;
        if (!own) { fills[i] = { ...f, ink: 'other', x1: 0, x2: 0 }; continue; }
        const r = own.getBoundingClientRect();
        const at = { x1: r.left, y1: r.top, x2: r.right, y2: r.bottom };
        fills.splice(i + 1, 0, { ...f, ...at });
        fillEls.splice(i + 1, 0, own);
        const m = marks.findIndex((x) => x.el === el);
        if (m >= 0) marks.splice(m + 1, 0, { ...marks[m], el: own, box: at });
        const g = grounds.findIndex((x) => x.el === el);
        if (g >= 0) grounds.splice(g + 1, 0, { ...grounds[g], ...at, el: own });
        if (holds(at, t)) held.add(own);
      } else held.add(el);
      break;
    }
  }
  const { whiten, blacken } = inkFixes(fills, texts, covers);
  for (const i of whiten) {
    const el = fillEls[i] as HTMLElement | SVGElement;
    if (!(el instanceof SVGElement)) {
      // (the outline inside the cell or box, so it moves nothing and shows in a table's own lines)
      el.style.backgroundColor = '#ffffff';
      el.style.outline = '0.75px solid #000000';
      el.style.outlineOffset = '-0.75px';
      continue;
    }
    const cs = getComputedStyle(el);
    el.style.fill = '#ffffff';
    if (cs.stroke === 'none') { el.style.stroke = '#000000'; el.style.strokeWidth = '0.75'; }
  }
  for (const i of blacken) {
    const el = textEls[i];
    if (el instanceof SVGElement) el.style.fill = '#000000';
    else el.style.color = '#000000';
  }

  const white = new Set([...whiten].map((i) => fillEls[i]));
  for (const g of grounds) if (white.has(g.el)) g.fill = 'tint';
  const again = overlay(marks.filter((m) => !white.has(m.el)), grounds, held);
  // (after the bonds, with its own share of the work: a page can have thousands of light rules)
  return overlay(lines, grounds, held) || again || whiten.size + blacken.size > 0;
}

/** What an element is to the marks over it: its fill, and its outline when that is wide enough to lose a bond on (`wide`, in CSS pixels). */
function groundOf(el: Element, cs: CSSStyleDeclaration, seen: number, shape: boolean, order: number, mark: boolean, tone?: Tone): Omit<Ground, keyof InkBox | 'view'> & { wide: number } | null {
  const none = { el, order, mark, fill: null, stroke: null, wide: 0 };
  const look = (paint: string, clear: string, tint: boolean): Look | null => {
    const ink = seen * alphaOf(clear) < 0.5 ? null : inkOf(paint);
    return ink === 'black' ? 'dark' : ink && (tint ? 'tint' : 'white');
  };
  const tint = el.hasAttribute('data-tint');
  const at = tone && seen >= 0.5 ? { tone } : {};
  // (a cell's data bar is over its color)
  if (!(el instanceof SVGElement)) return { ...none, ...at, fill: look(cs.backgroundColor, '1', tint) };
  if (tone) return { ...none, ...at };
  if (!shape || !(mark || el.matches(SHAPES))) return null;
  const m = cs.stroke === 'none' ? null : matrixOf(el), wide = m ? (parseFloat(cs.strokeWidth) || 0) * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) : 0;
  return { ...none, wide, fill: look(cs.fill, cs.fillOpacity, tint), stroke: mark || wide >= THIN ? look(cs.stroke, cs.strokeOpacity, false) : null };
}

const alphaOf = (v: string) => (v === '' || !Number.isFinite(Number(v)) ? 1 : Number(v));
// duplicate-ok: the part two boxes share, where scheme-arrange's union is the box round both
export const meet = (a: InkBox, b: InkBox | null): InkBox => (b ? { x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) } : a);

/** Where an SVG shows what is in it. One inside another says its contents' box, not its own, so that is worked out from its place. */
function portOf(svg: SVGSVGElement): InkBox {
  const m = svg.parentElement instanceof SVGElement ? matrixOf(svg.parentElement) : null;
  if (!m) { const r = svg.getBoundingClientRect(); return { x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }; }
  const [x, y, w, h] = [svg.x, svg.y, svg.width, svg.height].map((v) => v.baseVal.value);
  return boxIn({ x1: x, y1: y, x2: x + w, y2: y + h }, m, 0);
}

/** Whether words are on a mark: a little wider than it at most (100 in its diamond). */
function holds(f: InkBox, t: InkBox): boolean {
  const past = Math.min(t.x2 - t.x1, (f.x2 - f.x1) * 0.75) / 3;
  return t.x1 + past >= f.x1 && t.x2 - past <= f.x2;
}

function inFill(el: SVGGeometryElement, x: number, y: number): boolean {
  const m = el.getScreenCTM();
  if (!m) return true;
  try { return el.isPointInFill(new DOMPoint(x, y).matrixTransform(m.inverse())); } catch { return true; }
}

/** The one shape of a path of many that is at a point of the page, taken out as a path of its own after it (with what lies inside it: its holes). */
function takeOut(el: SVGGeometryElement, x: number, y: number): SVGGeometryElement | null {
  const m = matrixOf(el), p = m && new DOMPoint(x, y).matrixTransform(m.inverse());
  // (svg.ts writes every place as x and y from the drawing's corner, a curve's handles too: each piece is inside the box round them)
  const parts = (el.getAttribute('d') ?? '').split(/(?=M)/).filter(Boolean).map((d) => {
    const v = (d.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number), b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (let i = 0; i + 1 < v.length; i += 2) { b.x1 = Math.min(b.x1, v[i]); b.x2 = Math.max(b.x2, v[i]); b.y1 = Math.min(b.y1, v[i + 1]); b.y2 = Math.max(b.y2, v[i + 1]); }
    return { d, b, from: { x: v[0], y: v[1] } };
  });
  if (!p) return null;
  const one = el.cloneNode(false) as SVGGeometryElement;
  one.removeAttribute('id');
  el.after(one);
  const hit = parts.find(({ d, b }) => {
    if (p.x < b.x1 || p.x > b.x2 || p.y < b.y1 || p.y > b.y2) return false;
    one.setAttribute('d', d);
    return inFill(one, x, y);
  });
  if (!hit) { one.remove(); return null; }
  // (a hole starts and has its middle in the shape; a short bond beside a slanting one is only in its box)
  const within = (x: number, y: number) => { try { return one.isPointInFill(new DOMPoint(x, y)); } catch { return true; } };
  const mine = new Set(parts.filter((q) => q === hit || (q.b.x1 >= hit.b.x1 && q.b.x2 <= hit.b.x2 && q.b.y1 >= hit.b.y1 && q.b.y2 <= hit.b.y2 && within(q.from.x, q.from.y) && within((q.b.x1 + q.b.x2) / 2, (q.b.y1 + q.b.y2) / 2))));
  one.setAttribute('d', parts.filter((q) => mine.has(q)).map((q) => q.d).join(''));
  el.setAttribute('d', parts.filter((q) => !mine.has(q)).map((q) => q.d).join(''));
  return one;
}

/**
 * The one rule for bonds, arrows and symbols: each is drawn again in the other color, seen only where
 * its own color is lost. A black one is drawn white over what prints black, and a white one black over
 * a light color that prints white or the light part of a picture. So one half on a dark shape is white there and black beside it, and
 * none is ever an outline or two lines. One with words on it keeps its color, for them, and only its
 * outline is drawn again. Marks drawn one after another are done together, however many there are.
 */
function overlay(marks: readonly Mark[], grounds: readonly Ground[], held: ReadonlySet<Element>): boolean {
  let compared = MOST.compared, written = MOST.written;
  // (put on the page at the end: each one put there first would have the next one's place worked out again)
  const add: (() => void)[] = [];
  for (let i = 0, j = 0; i < marks.length; i = j) {
    const run = [marks[i]], { white } = marks[i];
    for (j = i + 1; j < marks.length && !marks[i].own && !marks[j].own && marks[j].white === white && marks[j].el === run[run.length - 1].el.nextElementSibling; j++) run.push(marks[j]);
    if ((compared -= grounds.length) < 0) break;
    const parent = run[0].el.parentElement, base = parent && matrixOf(parent);
    if (!base) continue;
    const box = run.reduce<InkBox>((b, m) => unionRect(b, m.box), run[0].box);
    // (a mark counts under a white one, which shows on a black bond)
    const near = grounds.filter((g) => g.order < run[0].order && g.el !== run[0].own && (!g.mark || white) && meets(g, box));
    const layers: Layer[] = [];
    for (const g of near) {
      if (g.fill) compared -= put(layers, g, g.fill === (white ? 'tint' : 'dark'), 'fill', box);
      if (g.stroke) compared -= put(layers, g, g.stroke === (white ? 'tint' : 'dark'), 'stroke', box);
      // (every place, then the dark ones over them)
      if (g.tone) compared -= put(layers, g, white, 1, box) + put(layers, g, !white, 2, box);
      if (compared < 0 || layers.length > MOST.layers) break;
    }
    if (compared < 0) break;
    if (!layers.length || layers.length > MOST.layers) continue;
    const looks = run.map(({ el }) => { const cs = getComputedStyle(el); return { el, fill: cs.fill !== 'none', stroke: cs.stroke !== 'none' }; });
    const all = document.createElementNS(SVG, 'g');
    all.setAttribute('data-again', '1');
    // (an outline's own part apart, so what a clip can say is a clip)
    for (const l of layers.flatMap((l) => (l.whole ? [l] : [false, true].map((m) => ({ ...l, masked: m, parts: l.parts.filter((p) => needsMask(p, box) === m) })).filter((x) => x.parts.length)))) {
      const again = document.createElementNS(SVG, 'g'), to = l.lost === white ? '#000000' : '#ffffff';
      if (!l.whole) {
        const cut = cutTo(l.parts, l.masked!, base, box);
        if (!cut) continue;
        again.setAttribute(cut.localName === 'mask' ? 'mask' : 'clip-path', `url(#${cut.id})`);
        all.append(cut);
      }
      for (const { el, fill, stroke } of looks) {
        const copy = el.cloneNode(false) as SVGElement;
        copy.removeAttribute('data-ink');
        copy.removeAttribute('id');
        if (fill || held.has(el)) copy.style.fill = held.has(el) || el.getAttribute('data-ink') === 'line' ? 'none' : to;
        if (stroke || held.has(el)) copy.style.stroke = to;
        if (held.has(el)) copy.style.strokeWidth = '1';
        again.append(copy);
      }
      all.append(again);
    }
    // (counted as it is written: a page of bonds is one long path)
    if ((written -= all.outerHTML.length) < 0) break;
    add.push(() => run[run.length - 1].el.after(all));
  }
  for (const go of add) go();
  return add.length > 0;
}

/** The shape drawn just before one, also where each is in a group cut to the same rectangle (svg.ts itemsToSvg). */
function shapeBefore(el: Element): Element | null {
  const g = el.parentElement, cut = g?.getAttribute('clip-path');
  if (el.previousElementSibling || !cut) return el.previousElementSibling;
  const last = g!.previousElementSibling;
  return last?.getAttribute('clip-path') === cut ? last.lastElementChild : null;
}

const meets = (a: InkBox, b: InkBox) => a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;
/** Whether two boxes share more than an edge (rows of cells, one under another, don't). */
const overlap = (a: InkBox, b: InkBox) => a.x1 + 0.05 < b.x2 && a.x2 - 0.05 > b.x1 && a.y1 + 0.05 < b.y2 && a.y2 - 0.05 > b.y1;

/** Things under some marks that are painted one after another and that the marks' color is lost on, or shows on, alike; `whole`: under all of them. */
interface Layer { lost: boolean; whole?: boolean; masked?: boolean; parts: { g: Ground; what: Part }[] }
/** A shape's fill or outline, or the places of a picture this dark or darker (Tone). */
type Part = 'fill' | 'stroke' | 1 | 2;

/** Puts what is painted next on the layers, the later ones over the earlier; returns how many comparisons that took. */
function put(layers: Layer[], g: Ground, lost: boolean, what: Part, box: InkBox): number {
  let took = 1;
  // (all on one plain box, a slide's background: nothing before it shows)
  if (what === 'fill' && g.x1 <= box.x1 && g.y1 <= box.y1 && g.x2 >= box.x2 && g.y2 >= box.y2 && (g.plain ??= plainBox(g.el))) {
    layers.length = 0;
    if (lost) layers.push({ lost, whole: true, parts: [] });
    return took;
  }
  // with the last of its kind, unless something between them is under it
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.lost === lost) { if (!l.whole) l.parts.push({ g, what }); return took; }
    took += l.parts.length;
    if (l.whole || l.parts.some((p) => overlap(p.g, g))) { layers.push({ lost, parts: [{ g, what }] }); return took; }
  }
  if (lost) layers.unshift({ lost, parts: [{ g, what }] });
  return took;
}

/** From an SVG element's own space to the window's, which is an HTML element's; null when it has none. */
function matrixOf(el: Element): DOMMatrix | null {
  const m = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
  if (m) {
    const d = new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]);
    return Math.abs(d.a * d.d - d.b * d.c) > 1e-9 ? d : null;
  }
  return el instanceof SVGElement ? null : new DOMMatrix();
}

/** Whether a shape is its whole box: a cell, or a rectangle that isn't turned. */
function plainBox(el: Element): boolean {
  if (!(el instanceof SVGElement)) return true;
  const m = matrixOf(el);
  if (!m || (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6) || el.closest('[clip-path]')) return false;
  if (el.localName === 'rect') return !el.getAttribute('rx') && !el.getAttribute('ry');
  return /^M([-\d.]+) ([-\d.]+)L([-\d.]+) \2L\3 ([-\d.]+)L\1 \4(L\1 \2)?Z?$/.test(el.getAttribute('d') ?? '');
}

const num = (v: number) => String(Math.round(v * 1000) / 1000);

/** What a shape is cut off by, with the slide it is on; not for marks on that slide, which are cut off with it. */
const cutOff = ({ view: v }: Ground, box: InkBox) => (v && (v.x1 > box.x1 + 0.5 || v.y1 > box.y1 + 0.5 || v.x2 < box.x2 - 0.5 || v.y2 < box.y2 - 0.5) ? v : null);
const needsMask = ({ g, what }: Layer['parts'][number], box: InkBox) => what === 'stroke' || !!cutOff(g, box) || (g.el instanceof SVGElement && !!g.el.closest('[clip-path]'));

/**
 * What a layer's marks are cut to, in the space `base` leads from: a clip, which prints as sharp lines, or a mask where a clip can't say it
 * (an outline, or a shape itself cut), which some printers' files hold as a fine picture.
 */
function cutTo(parts: Layer['parts'], masked: boolean, base: DOMMatrix, box: InkBox): SVGElement | null {
  const inv = base.inverse(), b = boxIn(box, inv);
  if (![b.x1, b.y1, b.x2, b.y2].every(Number.isFinite)) return null;
  const cut = document.createElementNS(SVG, masked ? 'mask' : 'clipPath');
  if (masked) for (const [k, v] of Object.entries({ maskUnits: 'userSpaceOnUse', x: num(b.x1), y: num(b.y1), width: num(b.x2 - b.x1), height: num(b.y2 - b.y1) })) cut.setAttribute(k, v);
  for (const { g, what } of parts) {
    const html = g.el instanceof SVGElement ? null : placed(g);
    let m = html ? html.m : matrixOf(g.el);
    // (an HTML element's place is far from the marks' own, as the page is laid out out of sight: its corners are worked out in their space, not rounded with a matrix)
    const to = html && inv.multiply(html.m), at: At = (x, y) => { const p = to ? new DOMPoint(x, y).matrixTransform(to) : { x, y }; return `${num(p.x)} ${num(p.y)}`; };
    let it = m && (typeof what === 'number' ? toneShape(html ?? attrBox(g.el), g.tone!, what, boxIn(box, m.inverse()), at) : html ? pathOf(boxPath(html.x, html.y, html.x + html.w, html.y + html.h, at)) : shapeOf(g, what));
    if (!m || !it) continue;
    // out from the shape, through the clips it is cut by (each in the space of what it is on), to where the marks are
    for (let p: Element | null = g.el; p instanceof SVGElement; p = p.parentElement) {
      const clip = p.getAttribute('clip-path'), to: DOMMatrix | null = clip ? matrixOf(p) : null;
      if (!to) continue;
      const by = document.createElementNS(SVG, 'g');
      by.setAttribute('clip-path', clip!);
      by.append(moved(it, to.inverse().multiply(m)));
      it = by;
      m = to;
    }
    if (!html) it = moved(it, inv.multiply(m));
    const off = cutOff(g, box);
    if (off) {
      const v = boxIn(off, inv, 0), size = [v.x1, v.y1, v.x2 - v.x1, v.y2 - v.y1].map(num), by = document.createElementNS(SVG, 'svg');
      ['x', 'y', 'width', 'height'].forEach((k, i) => by.setAttribute(k, size[i]));
      by.setAttribute('viewBox', size.join(' '));
      by.append(it);
      it = by;
    }
    cut.append(it);
  }
  // (named by what is in it: pages printed together never share a name for different ones)
  cut.id = clipName('ink', cut.outerHTML);
  return cut;
}

/** The box, in the space `m` leads to, round one on the page with room for its lines' ends and points. */
function boxIn(box: InkBox, m: DOMMatrix, past = 40): InkBox {
  const ends = [[box.x1 - past, box.y1 - past], [box.x2 + past, box.y1 - past], [box.x1 - past, box.y2 + past], [box.x2 + past, box.y2 + past]].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
  const xs = ends.map((p) => p.x), ys = ends.map((p) => p.y);
  return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
}

function moved(it: SVGElement, m: DOMMatrix): SVGElement {
  const v = [m.a, m.b, m.c, m.d, m.e, m.f].map((x) => Math.round(x * 1e5) / 1e5);
  if (v.join() === '1,0,0,1,0,0') return it;
  // (a clip's shapes are moved themselves: it can't hold a group)
  const on = it.localName === 'g' || it.localName === 'svg' || it.hasAttribute('transform') ? document.createElementNS(SVG, 'g') : it;
  if (on !== it) on.append(it);
  on.setAttribute('transform', `matrix(${v.join(' ')})`);
  return on;
}

/** A place as a path writes it. */
type At = (x: number, y: number) => string;
const boxPath = (x1: number, y1: number, x2: number, y2: number, at: At) => `M${at(x1, y1)}L${at(x2, y1)}L${at(x2, y2)}L${at(x1, y2)}Z`;

interface Place { x: number; y: number; w: number; h: number }
/** An HTML element's box along its own sides, and the way from there to the window: a turned one's box on the page has its sides swapped, or is larger. */
function placed(g: Ground): Place & { m: DOMMatrix } {
  const w = g.x2 - g.x1, h = g.y2 - g.y1;
  let t: DOMMatrix | null = null;
  for (let p: Element | null = g.el; p; p = p.parentElement) {
    const by = getComputedStyle(p).transform;
    if (by && by !== 'none') t = t ? new DOMMatrix(by).multiply(t) : new DOMMatrix(by);
  }
  if (!t || Math.abs(t.b) + Math.abs(t.c) < 1e-6) return { x: g.x1, y: g.y1, w, h, m: new DOMMatrix() };
  const own = g.el as HTMLElement, ow = own.offsetWidth, oh = own.offsetHeight;
  // (about its middle, which is the same turned or not)
  return { x: -ow / 2, y: -oh / 2, w: ow, h: oh, m: new DOMMatrix([t.a, t.b, t.c, t.d, (g.x1 + g.x2) / 2, (g.y1 + g.y2) / 2]) };
}
function attrBox(el: Element): Place {
  const side = (a: string) => Number.parseFloat(el.getAttribute(a) ?? '') || 0;
  return { x: side('x'), y: side('y'), w: side('width'), h: side('height') };
}

/** An SVG shape's fill, or its outline, in white in its own space. */
function shapeOf(g: Ground, what: 'fill' | 'stroke'): SVGElement {
  const it = document.createElementNS(SVG, g.el.localName);
  const copy = (names: string[]) => { for (const a of names) { const v = g.el.getAttribute(a); if (v !== null) it.setAttribute(a, v); } };
  copy(['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'points']);
  it.setAttribute('fill', what === 'fill' ? '#ffffff' : 'none');
  if (what === 'stroke') {
    copy(['stroke-linecap', 'stroke-linejoin', 'stroke-dasharray']);
    it.setAttribute('stroke', '#ffffff');
    it.setAttribute('stroke-width', getComputedStyle(g.el).strokeWidth);
  }
  return it;
}

function pathOf(d: string): SVGElement {
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', d);
  p.setAttribute('fill', '#ffffff');
  return p;
}

/** The places of a picture that are `least` or darker, in the box near them, a rectangle for each stretch of rows alike. */
function toneShape({ x, y, w, h }: Place, t: Tone, least: number, b: InkBox, at: At): SVGElement | null {
  const cw = (w * (t.w ?? 1)) / t.cols, ch = (h * (t.h ?? 1)) / t.rows;
  if (!(cw > 0) || !(ch > 0)) return null;
  const c1 = Math.max(0, Math.floor((b.x1 - x) / cw)), c2 = Math.min(t.cols, Math.ceil((b.x2 - x) / cw)), r1 = Math.max(0, Math.floor((b.y1 - y) / ch)), r2 = Math.min(t.rows, Math.ceil((b.y2 - y) / ch));
  // (a rectangle goes on down while the rows have the same stretch: a picture dark all over is one, which prints as a sharp clip)
  const d: string[] = [];
  let open = new Map<string, number>();
  for (let r = r1; r <= r2; r++) {
    const row = new Map<string, number>();
    for (let c = c1; r < r2 && c < c2; c++) {
      const from = c;
      while (c < c2 && t.cells[r * t.cols + c] >= least) c++;
      if (c > from) row.set(`${from} ${c}`, open.get(`${from} ${c}`) ?? r);
    }
    for (const [k, top] of open) {
      if (row.has(k)) continue;
      const [from, to] = k.split(' ').map(Number);
      d.push(boxPath(x + from * cw, y + top * ch, x + to * cw, y + r * ch, at));
    }
    open = row;
  }
  return d.length ? pathOf(d.join('')) : null;
}
