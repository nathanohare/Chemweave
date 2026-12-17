// @vitest-environment jsdom
//
// [C] batch 52: slide show and Slide Sorter lows from the Presentation and Design batch (coordinators #1226). Each test fails before its fix.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size: { w: number; h: number } }) => {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const k = Math.min(w / p.size.w, h / p.size.h);
    return { x: (w - p.size.w * k) / 2, y: (h - p.size.h * k) / 2, k };
  },
  drawDrawing: () => undefined,
  drawCanvasUnder: () => undefined,
  drawScreen: () => undefined,
  drawKeyTitle: () => undefined,
}));
vi.mock('../src/text/layout', async (orig) => ({
  ...(await orig<typeof import('../src/text/layout')>()),
  layoutText: () => ({ box: { x1: 0, y1: 0, x2: 200, y2: 30 }, lines: [] }) as never,
}));
// (any point in a text with a link is on its link: where the words fall is not what is checked)
vi.mock('../src/links', async (orig) => ({
  ...(await orig<typeof import('../src/links')>()),
  linkAtPoint: () => ({ link: 'https://example.org/' }),
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { ShowInk } from '../src/ui/show-ink';
import { SlideList, type SlideListHooks } from '../src/ui/slide-list';

const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView ??= () => {};

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('blank');
  d.go(0);
  return d;
}

describe('Slide show ▸ a link under a picture', () => {
  it('opens through a picture made wholly see-through with Picture Format\'s Transparency', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    doc.edit('s', () => {
      doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true, link: 'https://example.org/' } as never);
      doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 400, y2: 200, src: '', fx: { alpha: 1 } } as never);
    });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(250, 150, 0)?.link).toBe('https://example.org/');
  });
});

describe('Slide show ▸ ink and a black or white screen', () => {
  function ink() {
    const root = document.createElement('div');
    const canvas = document.createElement('canvas');
    root.append(canvas);
    document.body.append(root);
    const i = new ShowInk(root, canvas, { slide: () => 0, place: () => ({ x: 0, y: 0, k: 1 }) }, false);
    const overlay = root.querySelector<HTMLCanvasElement>('canvas.show-ink')!;
    const at = (type: string, x: number, y = 5) => new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1 });
    return { i, overlay, at };
  }

  it('keeps the stroke being drawn when the screen is blanked or another tool selected', () => {
    const t = ink();
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5));
    t.overlay.dispatchEvent(t.at('pointermove', 40));
    t.i.cover(true);
    expect(t.i.all().get(0)?.length).toBe(1);
    // (switched to the eraser with the button still held: the press that drew erases nothing)
    t.i.cover(false);
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 50));
    t.overlay.dispatchEvent(t.at('pointermove', 40, 50));
    t.i.use('eraser');
    t.overlay.dispatchEvent(t.at('pointermove', 41, 50));
    expect(t.i.all().get(0)?.length).toBe(2);
  });

  it('erases no hidden ink while the screen is blanked', () => {
    const t = ink();
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5));
    t.overlay.dispatchEvent(t.at('pointermove', 40));
    t.overlay.dispatchEvent(t.at('pointerup', 40));
    t.i.use('eraser');
    t.i.cover(true);
    // (the eraser dragged over it: the pointer can stay captured after the screen is covered)
    t.overlay.dispatchEvent(t.at('pointerdown', 20));
    t.overlay.dispatchEvent(t.at('pointermove', 30));
    expect(t.i.all().get(0)?.length).toBe(1);
    // (nor Erase All Ink on Slide)
    t.i.eraseSlide();
    expect(t.i.all().get(0)?.length).toBe(1);
  });
});

describe('Slide Sorter ▸ Down and Up', () => {
  it('go by the rows laid out even when the width\'s estimate is one a row', () => {
    const d = deckOf(6);
    const hooks: SlideListHooks = { go: (i) => d.go(i), remove() {}, duplicate() {}, add() {}, copy() {}, cut() {}, paste() {}, menu() {} };
    const el = document.createElement('div');
    document.body.append(el);
    const list = new SlideList(el, hooks, { grid: true });
    list.show(d);
    const l = list as unknown as { items: (HTMLElement | null)[]; list: HTMLElement; thumbW: number; onKey: (e: KeyboardEvent) => void };
    // (an estimate of one a row, but three a row laid out)
    Object.defineProperty(l.list, 'clientWidth', { value: l.thumbW + 30, configurable: true });
    l.items.forEach((it, i) => {
      Object.defineProperty(it!, 'offsetHeight', { value: 90, configurable: true });
      Object.defineProperty(it!, 'offsetTop', { value: 20 + Math.floor(i / 3) * 120, configurable: true });
    });
    d.go(1);
    l.onKey(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(d.index).toBe(4);
    l.onKey(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(d.index).toBe(1);
  });
});
