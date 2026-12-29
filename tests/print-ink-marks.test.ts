// @vitest-environment jsdom
// File > Print > Pure Black and White, with the page laid out: a bond, an arrow or a symbol is white
// where it is on something that prints black and black beside it, never an outline or two lines.
// jsdom lays nothing out and paints nothing, so the few shapes here (boxes and level lines, one unit
// to a pixel) are laid out below, and looked at a point at a time in the order they are painted.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { recolorMarkup } from '../src/print-color';
import { fixInk, type Tone } from '../src/ui/print-ink';
import { toneCells } from '../src/ui/print-pictures';

type Box = { x1: number; y1: number; x2: number; y2: number };
const NONE: Box = { x1: 0, y1: 0, x2: 0, y2: 0 };
/** The boxes a shape is made of, one for each M in its path. */
function boxes(el: Element): Box[] {
  const n = (a: string) => Number(el.getAttribute(a) ?? 0);
  if (el.localName === 'text') return [{ x1: n('x'), y1: n('y') - 6, x2: n('x') + n('data-w'), y2: n('y') + 2 }];
  if (el.localName !== 'path') return el.hasAttribute('width') ? [{ x1: n('x'), y1: n('y'), x2: n('x') + n('width'), y2: n('y') + n('height') }] : [];
  return (el.getAttribute('d') ?? '').split(/(?=M)/).filter(Boolean).map((d) => {
    let x = 0, y = 0;
    const b = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
    for (const [, k, args] of d.matchAll(/([MLhvZ])([^MLhvZ]*)/g)) {
      const v = args.trim().split(/[ ,]+/).map(Number);
      if (k === 'M' || k === 'L') [x, y] = v; else if (k === 'h') x += v[0]; else if (k === 'v') y += v[0];
      b.x1 = Math.min(b.x1, x); b.x2 = Math.max(b.x2, x); b.y1 = Math.min(b.y1, y); b.y2 = Math.max(b.y2, y);
    }
    return b;
  });
}
const round = (bs: Box[]): Box => (bs.length ? { x1: Math.min(...bs.map((b) => b.x1)), y1: Math.min(...bs.map((b) => b.y1)), x2: Math.max(...bs.map((b) => b.x2)), y2: Math.max(...bs.map((b) => b.y2)) } : NONE);
const inside = (b: Box, x: number, y: number, by = 0) => x >= b.x1 - by && x <= b.x2 + by && y >= b.y1 - by && y <= b.y2 + by;

let layouts = 0;
beforeAll(() => {
  const style = window.getComputedStyle.bind(window);
  const rgb = (c: string) => { const m = /^#(..)(..)(..)$/.exec(c); return m ? `rgb(${m.slice(1).map((h) => parseInt(h, 16)).join(', ')})` : c; };
  vi.stubGlobal('getComputedStyle', (el: Element) => {
    if (!(el instanceof SVGElement)) return style(el);
    const own = (p: string, usual: string) => el.style.getPropertyValue(p) || el.getAttribute(p) || usual;
    return { fill: rgb(own('fill', '#000000')), stroke: rgb(own('stroke', 'none')), strokeWidth: own('stroke-width', '1'), fillOpacity: own('fill-opacity', '1'), strokeOpacity: own('stroke-opacity', '1'), opacity: own('opacity', '1'), overflow: 'visible' };
  });
  class Matrix {
    a = 1; b = 0; c = 0; d = 1; e = 0; f = 0;
    inverse() { return this; }
    multiply() { return this; }
  }
  vi.stubGlobal('DOMMatrix', Matrix);
  vi.stubGlobal('DOMPoint', class { constructor(public x: number, public y: number) {} matrixTransform() { return this; } });
  vi.stubGlobal('SVGGeometryElement', SVGElement);
  vi.stubGlobal('SVGGraphicsElement', SVGElement);
  Object.assign(SVGElement.prototype, {
    getBoundingClientRect(this: SVGElement) { layouts++; const b = round(boxes(this)); return new DOMRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1); },
    getScreenCTM: () => new Matrix(),
    isPointInFill(this: SVGElement, p: { x: number; y: number }) { return boxes(this).some((b) => inside(b, p.x, p.y)); },
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  for (const k of ['getBoundingClientRect', 'getScreenCTM', 'isPointInFill']) delete (SVGElement.prototype as unknown as Record<string, unknown>)[k];
});

/** A drawing as printed in Pure Black and White. */
function printed(shapes: string, tones?: (page: HTMLElement) => Map<Element, Tone>): HTMLElement {
  const page = document.createElement('div');
  page.innerHTML = recolorMarkup(`<svg width="200" height="100">${shapes}</svg>`, 'bw');
  document.body.replaceChildren(page);
  fixInk(page, tones?.(page));
  return page;
}
/** The color seen at a point of what is printed, words apart (a picture under it all: gray). */
function seen(page: Element, x: number, y: number): string {
  let color = '#ffffff';
  const on = (el: Element): string | null => {
    const cs = getComputedStyle(el), hex = (c: string) => `#${(c.match(/\d+/g) ?? []).slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
    const wide = parseFloat(cs.strokeWidth) / 2;
    if (cs.stroke !== 'none' && boxes(el).some((b) => inside(b, x, y, wide) && !(b.x2 - b.x1 > 2 * wide && b.y2 - b.y1 > 2 * wide && inside(b, x, y, -wide)))) return hex(cs.stroke);
    return cs.fill !== 'none' && boxes(el).some((b) => inside(b, x, y)) ? hex(cs.fill) : null;
  };
  for (const el of page.querySelectorAll('image, path, rect')) {
    // (jsdom's selectors don't know clipPath, in small and capital letters)
    if (el.parentElement?.localName === 'clipPath' || el.closest('mask, defs')) continue;
    if (el.localName === 'image') { if (boxes(el).some((b) => inside(b, x, y))) color = 'picture'; continue; }
    const c = on(el);
    if (!c) continue;
    const cut = el.closest('[mask], [clip-path]'), by = cut && page.querySelector(`[id="${/#([^)]*)/.exec(cut.getAttribute('mask') ?? cut.getAttribute('clip-path')!)![1]}"]`);
    if (by && ![...by.querySelectorAll('path, rect')].some((s) => on(s))) continue;
    color = c;
  }
  return color;
}
const BLACK = '#000000', WHITE = '#ffffff';
const box = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}L${x2} ${y1}L${x2} ${y2}L${x1} ${y2}Z`;
const fill = (d: string, color: string, more = '') => `<path d="${d}" fill="${color}" ${more}/>`;
const wedge = (x1: number, y1: number, x2: number, y2: number, color = '#ff8800') => fill(box(x1, y1, x2, y2), color, 'data-ink="1"');

describe('light outlines in Pure Black and White', () => {
  const line = (d: string, color: string, wide = 2) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${wide}"/>`;
  it('are white on a dark shape and black beside it', () => {
    const p = printed(`${fill(box(0, 0, 100, 100), '#203060')}${line(box(20, 20, 150, 60), '#ffcc66')}`);
    expect(seen(p, 60, 20)).toBe(WHITE);
    expect(seen(p, 120, 20)).toBe(BLACK);
    // (a dark one was as lost in color)
    expect(seen(printed(`${fill(box(0, 0, 100, 100), '#203060')}${line(box(20, 20, 150, 60), '#101010')}`), 60, 20)).toBe(BLACK);
  });
  it('round a dark shape of their own are one line, black on paper and white on something dark', () => {
    const own = `${fill(box(20, 20, 80, 60), '#802020')}${line(box(20, 20, 80, 60), '#ffcc66', 4)}`;
    const paper = printed(own), dark = printed(`${fill(box(0, 0, 100, 100), '#203060')}${own}`);
    for (const y of [19, 21]) { expect(seen(paper, 50, y)).toBe(BLACK); expect(seen(dark, 50, y)).toBe(WHITE); }
    // (also where the fill and the outline are each in a group cut to the same rectangle, or one shape)
    const cut = (x: string) => `<g clip-path="url(#c)">${x}</g>`, [a, b] = own.split(/(?=<path d="[^"]*" fill="none")/);
    const clip = '<defs><clipPath id="c"><rect x="0" y="0" width="200" height="100"/></clipPath></defs>';
    expect(printed(clip + cut(a) + cut(b)).querySelectorAll('[data-again]')).toHaveLength(0);
    const one = `<path d="${box(20, 20, 80, 60)}" fill="#802020" stroke="#ffcc66" stroke-width="4"/>`, lit = printed(`${fill(box(0, 0, 100, 100), '#203060')}${one}`);
    expect([seen(lit, 50, 19), seen(lit, 50, 40)]).toEqual([WHITE, BLACK]);
    expect(printed(one).querySelectorAll('[data-again]')).toHaveLength(0);
  });
});

describe('bonds in Pure Black and White', () => {
  it('are white on a dark shape and black beside it, all the way across', () => {
    const p = printed(`${fill(box(0, 0, 100, 100), '#203060')}${wedge(50, 40, 150, 50)}`);
    expect(seen(p, 75, 45)).toBe(WHITE);
    expect(seen(p, 125, 45)).toBe(BLACK);
    // no outline round it: paper right above and below it
    expect(seen(p, 125, 38.9)).toBe(WHITE);
    expect(seen(p, 75, 39)).toBe(BLACK);
  });
  it('are left as they are on paper and on a light color, a white one made black there', () => {
    const p = printed(`${fill(box(0, 0, 100, 100), '#ffd070')}${wedge(10, 10, 150, 20)}${wedge(10, 30, 150, 40, '#ffffff')}`);
    for (const x of [50, 125]) expect(seen(p, x, 15)).toBe(BLACK);
    expect(seen(p, 50, 35)).toBe(BLACK);
    expect(seen(p, 125, 35)).toBe(WHITE);
  });
  it('are solid white on a dark picture and black on the light part of one', () => {
    // the left half dark, the right half light
    const tone: Tone = { cols: 2, rows: 1, cells: [2, 1] };
    const p = printed(`<image x="0" y="0" width="200" height="100"/>${wedge(50, 40, 150, 50)}`, (page) => new Map([[page.querySelector('image')!, tone]]));
    expect(seen(p, 75, 45)).toBe(WHITE);
    expect(seen(p, 125, 45)).toBe(BLACK);
    for (const x of [75, 125]) expect(seen(p, x, 38.9)).toBe('picture');
  });
  it('are white on a thick dark outline, and not cut by a thin one', () => {
    const frame = (w: number) => `<path d="${box(20, 20, 180, 90)}" fill="none" stroke="#203060" stroke-width="${w}"/>`;
    const thick = printed(`${frame(20)}${wedge(50, 5, 60, 60)}`);
    expect(seen(thick, 55, 20)).toBe(WHITE);
    expect(seen(thick, 55, 45)).toBe(BLACK);
    const thin = printed(`${frame(1)}${wedge(50, 5, 60, 60)}`);
    expect(seen(thin, 55, 20)).toBe(BLACK);
  });
  it('show on a light shape over a dark one', () => {
    const p = printed(`${fill(box(0, 0, 200, 100), '#203060')}${fill(box(50, 0, 100, 100), '#ffee99')}${wedge(10, 40, 150, 50)}`);
    expect([25, 75, 125].map((x) => seen(p, x, 45))).toEqual([WHITE, BLACK, WHITE]);
  });
  it('are white on a dark gradient, painted as thin bands, and not cut by the thin lines of a table', () => {
    // a highlight 80 wide in 32 bands of 2.5, as pictures, copies and prints have a gradient
    const bands = Array.from({ length: 32 }, (_, i) => fill(box(10 + i * 2.5, 20, 12.5 + i * 2.5, 70), i < 16 ? '#102040' : '#ffe0a0', 'data-band="1"')).join('');
    const p = printed(`${bands}${wedge(0, 40, 150, 50)}`);
    expect([5, 11, 30, 48, 60, 120].map((x) => seen(p, x, 45))).toEqual([BLACK, WHITE, WHITE, WHITE, BLACK, BLACK]);
    expect(seen(p, 30, 30)).toBe(BLACK);
    const lines = [box(10, 0, 11, 90), box(10, 0, 190, 1), box(100, 0, 101, 90), box(10, 89, 190, 90)].map((d) => fill(d, '#000000')).join('');
    expect(seen(printed(`${lines}${wedge(0, 40, 150, 50)}`), 100.5, 45)).toBe(BLACK);
  });
  it('in white show on a black bond over a light color', () => {
    const p = printed(`${fill(box(0, 0, 200, 100), '#ffd070')}${wedge(0, 30, 100, 60, '#000000')}${wedge(20, 40, 150, 50, '#ffffff')}`);
    expect(seen(p, 50, 45)).toBe(WHITE);
    expect(seen(p, 125, 45)).toBe(BLACK);
  });
  it('with a number on them keep their color for it, and get an outline', () => {
    const number = '<text x="45" y="42" data-w="8" fill="#ffffff">1</text>';
    const dark = printed(`${fill(box(0, 0, 200, 100), '#203060')}${wedge(40, 30, 60, 50, '#000000')}${number}`);
    expect(seen(dark, 50, 45)).toBe(BLACK);
    expect(seen(dark, 40, 45)).toBe(WHITE);
    expect(dark.querySelector('text')!.style.fill).toBe('');
    // a white one on a light color: the number black, on white
    const tint = printed(`${fill(box(0, 0, 200, 100), '#ffd070')}${wedge(40, 30, 60, 50, '#ffffff')}${number}`);
    expect(seen(tint, 50, 45)).toBe(WHITE);
    expect(seen(tint, 40, 45)).toBe(BLACK);
    expect(getComputedStyle(tint.querySelector('text')!).fill).toBe('rgb(0, 0, 0)');
  });
  it('beside a slanting one that words are on keep their color, in its box though not in it', () => {
    // (jsdom has no path geometry: the triangle's own test here)
    const inBoxes = (SVGElement.prototype as unknown as { isPointInFill: (p: { x: number; y: number }) => boolean }).isPointInFill;
    const triangle = 'M0 0L100 0L0 100Z', holes = 'M10 40L20 40L20 50L10 50Z';
    Object.assign(SVGElement.prototype, { isPointInFill(this: SVGElement, p: { x: number; y: number }) { return this.getAttribute('d') === triangle ? p.x >= 0 && p.y >= 0 && p.x + p.y <= 100 : inBoxes.call(this, p); } });
    const p = printed(`${fill(triangle + holes + box(60, 60, 70, 70), '#000000', 'data-ink="1"')}<text x="10" y="17" data-w="8" fill="#000000">1</text>`);
    Object.assign(SVGElement.prototype, { isPointInFill: inBoxes });
    const [rest, own] = [...p.querySelectorAll('path')].filter((x) => !x.closest('[data-again]'));
    expect(rest.getAttribute('d')).toBe(box(60, 60, 70, 70));
    expect(own.getAttribute('d')).toBe(triangle + holes);
    // (a color set on a style reads back as rgb(), as in a browser)
    expect([rest.style.fill, own.style.fill]).toEqual(['', 'rgb(255, 255, 255)']);
  });
  it('of one path are looked at apart where words are on one of them', () => {
    const p = printed(`${fill(box(10, 10, 90, 30) + box(10, 50, 90, 60), '#30a0ff', 'data-ink="1"')}<text x="30" y="22" data-w="30" fill="#000000">reflux</text>`);
    expect(seen(p, 20, 20)).toBe(WHITE);
    expect(seen(p, 20, 55)).toBe(BLACK);
  });
  it('and arrows over a data bar in a cell are white on the bar and black past it', () => {
    const page = document.createElement('div');
    page.innerHTML = `<table><tr><td>5</td></tr></table>${recolorMarkup(`<svg overflow="visible">${wedge(10, 40, 190, 50)}</svg>`, 'bw')}`;
    document.body.replaceChildren(page);
    const cell = page.querySelector('td')!;
    cell.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100);
    // (the bar's own picture is as large as the cell, dark for its first half)
    fixInk(page, new Map([[cell, { cols: 2, rows: 1, cells: [2, 0], w: 1, h: 1 }]]));
    expect(seen(page, 50, 45)).toBe(WHITE);
    expect(seen(page, 150, 45)).toBe(BLACK);
  });
  it('and arrows over a data bar in a dark cell are white past the bar too, and black on a light one', () => {
    for (const [cells, on] of [[[2, 0], WHITE], [[1, 0], BLACK]] as const) {
      const page = document.createElement('div');
      page.innerHTML = `<table><tr><td style="background-color:#000000;color:#ffffff">5</td></tr></table>${recolorMarkup(`<svg overflow="visible">${wedge(10, 40, 190, 50)}</svg>`, 'bw')}`;
      document.body.replaceChildren(page);
      const cell = page.querySelector('td')!;
      cell.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100);
      fixInk(page, new Map([[cell, { cols: 2, rows: 1, cells, w: 1, h: 1 }]]));
      expect([seen(page, 50, 45), seen(page, 150, 45)]).toEqual([on, WHITE]);
    }
  });
  it('in white are black on the light part of a picture', () => {
    const p = printed(`<image x="0" y="0" width="200" height="100"/>${wedge(50, 40, 250, 50, '#ffffff')}`, (page) => new Map([[page.querySelector('image')!, { cols: 2, rows: 1, cells: [2, 1] }]]));
    expect([75, 125, 225].map((x) => seen(p, x, 45))).toEqual([WHITE, BLACK, WHITE]);
  });
  it('are followed down a page of banded rows', () => {
    const rows = Array.from({ length: 200 }, (_, i) => fill(box(0, i * 10, 100, i * 10 + 10), i % 2 ? '#ffffff' : '#203060')).join('');
    const p = printed(`${rows}${wedge(40, 0, 50, 2000)}`);
    expect([5, 15, 1985, 1995].map((y) => seen(p, 45, y))).toEqual([WHITE, BLACK, WHITE, BLACK]);
  });
  it('by the thousand over a picture take a few looks at the page, not some for each', () => {
    const many = Array.from({ length: 3000 }, (_, i) => `M${i % 50 * 4} ${Math.floor(i / 50) + 10}h2`).join('');
    const dashes = Array.from({ length: 1000 }, (_, i) => `<path d="M${i % 50 * 4} ${Math.floor(i / 50) + 10}h2" fill="none" stroke="#ff0000" data-ink="1"/>`).join('');
    const tones = (page: HTMLElement) => new Map([[page.querySelector('image')!, { cols: 1, rows: 1, cells: [2] }]]);
    layouts = 0;
    const p = printed(`<image x="0" y="0" width="200" height="100"/><path d="${many}" fill="none" stroke="#ff0000" data-ink="1"/>${dashes}`, tones);
    expect(p.querySelectorAll('[data-again]')).toHaveLength(1);
    // (each shape's own box, and no more: nothing asked again between changes)
    expect(layouts).toBeLessThan(1002 * 3);
  });
});

it('a picture is dark where white shows better than black on it', () => {
  // equal contrast by WCAG 2.2 (1.4.3, relative luminance) at (1.05 x 0.05) ^ 0.5 - 0.05 = 0.179, sRGB gray 117
  expect([...toneCells([0, 0, 0, 255, 110, 110, 110, 255, 125, 125, 125, 255, 255, 255, 255, 255, 0, 0, 0, 40])]).toEqual([2, 2, 1, 1, 0]);
});
