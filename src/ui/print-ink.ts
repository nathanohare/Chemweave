// File > Print > Pure Black and White: words that would be lost against what is under them. The
// colors are changed one at a time (print-color.ts), which can put black words on a fill that also
// became black, or leave white words on a fill that became white. Here, with the page laid out, each
// fill under black words is made white with a black outline (as PowerPoint prints fills), and white
// words left on white are made black. A wedge bond, an arrowhead or an orbital's dark lobe has no
// words on it and stays black. Bonds, arrows and symbols (marked data-ink, render/svg.ts) are kept
// from being lost the same way: a skeleton drawn light on a dark slide.

export interface InkBox { x1: number; y1: number; x2: number; y2: number }
/** A fill on the page, in the order painted; 'other': a picture, whose words are left as they are. */
export interface InkFill extends InkBox { order: number; ink: 'black' | 'white' | 'other'; /** Itself a bond, arrow or symbol, so nothing another one is drawn on. */ mark?: boolean; /** White only as printed (print-color.ts, data-tint): a light color on screen. */ tint?: boolean }
/** Words, or (`mark`) a bond, arrow or symbol, which counts as on a fill only when all of it is. */
export interface InkText extends InkBox { order: number; white: boolean; mark?: boolean }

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
      if (t.mark ? f.mark || t.x1 < f.x1 || t.x2 > f.x2 || t.y1 < f.y1 || t.y2 > f.y2 : f.y2 - f.y1 < tall) continue;
      if (f.order > t.order || x < f.x1 || x > f.x2 || y < f.y1 || y > f.y2 || !covers(i, x, y)) continue;
      out.push(i);
      if (f.ink !== 'black') break;
    }
    return out;
  });
  texts.forEach((t, k) => { if (!t.white) for (const i of under[k]) if (fills[i].ink === 'black') whiten.add(i); });
  texts.forEach((t, k) => {
    if (!t.white) return;
    const top = under[k][0];
    // (a mark that was white on white, or on nothing, was not to be seen in color either)
    if (t.mark) {
      const lost = (i: number) => whiten.has(i) || !!fills[i].tint;
      if (top !== undefined && lost(top)) { blacken.add(k); return; }
      const from = top === undefined ? -1 : fills[top].order;
      // (one running out of a fill: black shows on both, unless part of it is on a fill that stays dark)
      const over = fills.flatMap((f, i) => (!f.mark && f.order < t.order && f.order > from && t.x1 < f.x2 && t.x2 > f.x1 && t.y1 < f.y2 && t.y2 > f.y1 ? [i] : []));
      if (over.some(lost) && !over.some((i) => fills[i].ink === 'black' && !whiten.has(i))) blacken.add(k);
      return;
    }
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

/** Fixes a page laid out in the window (already in black and white); true when something changed. */
export function fixInk(page: HTMLElement): boolean {
  const fills: InkFill[] = [], fillEls: Element[] = [], texts: InkText[] = [], textEls: (HTMLElement | SVGElement)[] = [];
  // how see-through each element is, with those it is in (a parent comes before what is in it)
  const clear = new Map<Element, number>();
  let order = 0;
  for (const el of page.querySelectorAll<HTMLElement | SVGElement>('*')) {
    order++;
    const svg = el instanceof SVGElement;
    if (svg && el.closest('defs, clipPath, mask, pattern, marker')) continue;
    const cs = getComputedStyle(el);
    const seen = (clear.get(el.parentElement!) ?? 1) * (cs.opacity === '' ? 1 : Number(cs.opacity));
    clear.set(el, seen);
    const mark = svg && el.hasAttribute('data-ink');
    const picture = el.matches('img, image');
    if (picture || (svg ? el.matches(SHAPES) : true)) {
      const paint = svg ? cs.fill : cs.backgroundColor;
      // (a gradient's colors are each black or white by now: words on one can't be counted on to show)
      const ink = picture ? 'other' : svg && paint.startsWith('url(') ? 'black' : inkOf(paint);
      if (ink && (picture || seen * (svg && cs.fillOpacity !== '' ? Number(cs.fillOpacity) : 1) >= 0.5)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) { fills.push({ order, ink, mark, tint: el.hasAttribute('data-tint'), x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }); fillEls.push(el); }
      }
    }
    if (mark) {
      const ink = inkOf(cs.fill) ?? inkOf(cs.stroke);
      const r = el.getBoundingClientRect();
      if (ink) { texts.push({ order, white: ink === 'white', mark, x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }); textEls.push(el); }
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
    if (el instanceof SVGElement) el.style[texts[i].mark && getComputedStyle(el).fill === 'none' ? 'stroke' : 'fill'] = '#000000';
    else el.style.color = '#000000';
  }
  return whiten.size + blacken.size > 0;
}
