// File > Print > Pure Black and White: what would be lost against what is under it. The colors are
// changed one at a time (print-color.ts), which can put black words on a fill that also became
// black, or leave white words on a fill that became white. Here, with the page laid out, each fill
// under black words is made white with a black outline (as PowerPoint prints fills), and white words
// left on white are made black. Then each bond, arrow and symbol (marked data-ink, render/svg.ts) is
// looked at along its length and drawn in the color that shows on what is there: white on black,
// black on white, and black with a thin white edge where it crosses both, a gradient or a picture.
// Marks never change a fill, so nothing beside them does either.

export interface InkBox { x1: number; y1: number; x2: number; y2: number }
/** A fill on the page, in the order painted; 'other': a picture, whose words are left as they are. */
export interface InkFill extends InkBox { order: number; ink: 'black' | 'white' | 'other'; /** Itself a bond, arrow or symbol: made white only for words wholly on it (the number in a mark), never for ones across it. */ mark?: boolean }
export interface InkText extends InkBox { order: number; white: boolean }

/**
 * The fills to make white and the words to make black (as positions in the lists). `covers` says
 * whether a fill whose box holds the words' middle is really there (a shape isn't its whole box).
 */
export function inkFixes(fills: readonly InkFill[], texts: readonly InkText[], covers: (fill: number, x: number, y: number) => boolean = () => true): { whiten: Set<number>; blacken: Set<number> } {
  const whiten = new Set<number>(), blacken = new Set<number>();
  const under = texts.map((t) => {
    const x = (t.x1 + t.x2) / 2, y = (t.y1 + t.y2) / 2, tall = (t.y2 - t.y1) * 0.6;
    const out: number[] = [];
    // (topmost first; one much lower than the words are tall is a line or a mark, not what they are on)
    for (let i = fills.length - 1; i >= 0; i--) {
      const f = fills[i];
      if (f.order > t.order || x < f.x1 || x > f.x2 || y < f.y1 || y > f.y2 || f.y2 - f.y1 < tall) continue;
      // (a white number a little wider than the mark it is on, 100 in its diamond, is still on it)
      const past = t.white ? (t.x2 - t.x1) / 3 : 0;
      if (f.mark && (t.x1 + past < f.x1 || t.x2 - past > f.x2)) continue;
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

/** What a point of a mark is on, as printed: `tint`, a color that prints white; `picture`, a picture or a gradient's mix. */
export type Ground = 'dark' | 'tint' | 'paper' | 'picture';

/**
 * How a mark is drawn, from what is under it along its length. `white`: it was white itself;
 * `held`: it has words on it (the number in an attachment mark), which are to stay readable.
 */
export function markLook(on: ReadonlySet<Ground>, white: boolean, held = false): 'white' | 'black' | 'edged' {
  const dark = on.has('dark'), mixed = on.has('picture');
  // (white on white paper was not to be seen in color either; on a picture it shows as it did)
  if (white && !on.has('tint')) return 'white';
  if (dark && !on.has('tint') && !on.has('paper') && !mixed && !held) return 'white';
  return dark || mixed ? 'edged' : 'black';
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

/** The most points looked at along one mark. */
const MAX_SAMPLES = 200;
/** And along one of many pieces (svg.ts keeps some together), which can lie anywhere on the page. */
const MAX_SAMPLES_MANY = 3000;
/** How far the white edge of a mark reaches past it, in CSS pixels. */
const EDGE = 1;

/** Fixes a page laid out in the window (already in black and white); true when something changed. */
export function fixInk(page: HTMLElement): boolean {
  const fills: InkFill[] = [], fillEls: Element[] = [], texts: InkText[] = [], textEls: (HTMLElement | SVGElement)[] = [];
  const marks: { el: SVGGeometryElement; box: InkBox; order: number; white: boolean }[] = [];
  // how see-through each element is, with those it is in (a parent comes before what is in it)
  const clear = new Map<Element, number>();
  // the part of the page an SVG shows (a slide in a handout: what runs off the slide isn't printed)
  const views = new Map<SVGSVGElement, InkBox | null>();
  const viewOf = (el: Element): InkBox | null => {
    const svg = el instanceof SVGElement ? el.ownerSVGElement : null;
    if (!svg) return null;
    let v = views.get(svg);
    if (v === undefined) {
      const r = svg.getBoundingClientRect(), out = viewOf(svg);
      v = getComputedStyle(svg).overflow === 'visible' ? out : meet({ x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }, out);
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
    const mark = svg && el.hasAttribute('data-ink');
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
    if (mark && el instanceof SVGGeometryElement) {
      const byFill = inkOf(cs.fill), ink = byFill ?? inkOf(cs.stroke);
      if (ink && seen * alphaOf(byFill ? cs.fillOpacity : cs.strokeOpacity) > 0.05) marks.push({ el, box: boxed(), order, white: ink === 'white' });
    } else if ([...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue ?? ''))) {
      const ink = inkOf(svg ? cs.fill : cs.color);
      const r = el.getBoundingClientRect();
      if (ink && r.width > 0) { texts.push({ order, white: ink === 'white', x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }); textEls.push(el); }
    }
  }
  const covers = (i: number, x: number, y: number) => {
    const el = fillEls[i];
    if (!(el instanceof SVGGeometryElement) || !el.isPointInFill) return true;
    const m = el.getScreenCTM();
    if (!m) return true;
    try { return el.isPointInFill(new DOMPoint(x, y).matrixTransform(m.inverse())); } catch { return true; }
  };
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

  const whitened = new Set([...whiten].map((i) => fillEls[i]));
  const grounds = fills.map((f, i) => ({ f, i })).filter(({ f }) => !f.mark);
  let changed = whiten.size + blacken.size > 0;
  for (const m of marks) {
    // (made white for the words on it)
    if (whitened.has(m.el)) continue;
    const near = grounds.filter(({ f }) => f.order < m.order && f.x1 <= m.box.x2 + 3 && f.x2 >= m.box.x1 - 3 && f.y1 <= m.box.y2 + 3 && f.y2 >= m.box.y1 - 3);
    // (on bare paper, or on white alone: it shows, or never did)
    if (near.every(({ f, i }) => f.ink === 'white' && !fillEls[i].hasAttribute('data-tint'))) continue;
    const on = new Set<Ground>();
    for (const [x, y] of samples(m.el, m.box)) {
      let g: Ground = 'paper';
      for (let k = near.length - 1; k >= 0; k--) {
        const { f, i } = near[k];
        if (x < f.x1 || x > f.x2 || y < f.y1 || y > f.y2 || !covers(i, x, y)) continue;
        g = f.ink === 'other' ? 'picture' : whiten.has(i) || (f.ink === 'white' && fillEls[i].hasAttribute('data-tint')) ? 'tint' : f.ink === 'black' ? 'dark' : 'paper';
        break;
      }
      on.add(g);
    }
    if (!on.size) continue;
    const mine = fillEls.indexOf(m.el);
    const held = mine >= 0 && texts.some((t, k) => t.white && !blacken.has(k) && t.order > m.order && covers(mine, (t.x1 + t.x2) / 2, (t.y1 + t.y2) / 2)
      && t.x1 < m.box.x2 && t.x2 > m.box.x1 && t.y1 < m.box.y2 && t.y2 > m.box.y1);
    const look = markLook(on, m.white, held);
    if (look === 'edged') { edge(m.el); changed = true; }
    if ((look === 'white') === m.white) continue;
    const cs = getComputedStyle(m.el), to = look === 'white' ? '#ffffff' : '#000000';
    if (inkOf(cs.fill)) m.el.style.fill = to;
    if (inkOf(cs.stroke)) m.el.style.stroke = to;
    changed = true;
  }
  return changed;
}

const alphaOf = (v: string) => (v === '' || !Number.isFinite(Number(v)) ? 1 : Number(v));
// duplicate-ok: the part two boxes share, where scheme-arrange's union is the box round both
export const meet = (a: InkBox, b: InkBox | null): InkBox => (b ? { x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) } : a);

/** Points along a mark on the page, about 4 pixels apart, a line's at both its sides (one lying along a shape's edge is on both); those cut off with the slide it is on are left out. */
function samples(el: SVGGeometryElement, box: InkBox): [number, number][] {
  const m = el.getScreenCTM();
  if (!m) return [];
  const out: [number, number][] = [];
  try {
    const length = el.getTotalLength(), scale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
    const many = (el.getAttribute('d')?.match(/M/g)?.length ?? 1) > 1;
    const n = Math.max(4, Math.min(many ? MAX_SAMPLES_MANY : MAX_SAMPLES, Math.ceil((length * scale) / 4)));
    const cs = getComputedStyle(el), half = cs.fill === 'none' ? ((parseFloat(cs.strokeWidth) || 0) * scale) / 2 : 0;
    const at = Array.from({ length: n + 1 }, (_, i) => el.getPointAtLength((length * i) / n).matrixTransform(m));
    const add = (x: number, y: number) => { if (x >= box.x1 - half - 0.5 && x <= box.x2 + half + 0.5 && y >= box.y1 - half - 0.5 && y <= box.y2 + half + 0.5) out.push([x, y]); };
    at.forEach((p, i) => {
      const a = at[Math.max(0, i - 1)], b = at[Math.min(n, i + 1)], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (half < 0.2 || !len) { add(p.x, p.y); return; }
      // (just inside each side, so one that ends flush with a shape isn't taken to run past it)
      const nx = (-(b.y - a.y) / len) * half * 0.8, ny = ((b.x - a.x) / len) * half * 0.8;
      add(p.x + nx, p.y + ny);
      add(p.x - nx, p.y - ny);
    });
  } catch { /* a path that can't be measured is left as it is */ }
  return out;
}

/** Draws a thin white edge round a mark: a wider white copy, under all the marks it touches (over them it would cut their ends). */
function edge(el: SVGGeometryElement): void {
  const cs = getComputedStyle(el), own = cs.stroke === 'none' ? 0 : parseFloat(cs.strokeWidth) || 0;
  const m = el.getScreenCTM(), scale = (m && Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))) || 1;
  const under = el.cloneNode(false) as SVGGeometryElement;
  under.removeAttribute('data-ink');
  under.setAttribute('data-edge', '1');
  under.style.stroke = '#ffffff';
  under.style.strokeWidth = String(own + (2 * EDGE) / scale);
  if (cs.fill !== 'none') under.style.fill = '#ffffff';
  let first: Element = el;
  for (let p = el.previousElementSibling; p && (p.hasAttribute('data-ink') || p.hasAttribute('data-edge')); p = p.previousElementSibling) first = p;
  first.before(under);
}
