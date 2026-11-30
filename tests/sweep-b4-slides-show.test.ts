// @vitest-environment jsdom
// Sweep batch 4, the slide show: what a click can reach.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/deck/slide-view', () => ({
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size: { w: number; h: number } }) => {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const k = Math.min(w / p.size.w, h / p.size.h);
    return { x: (w - p.size.w * k) / 2, y: (h - p.size.h * k) / 2, k };
  },
  drawDrawing: () => undefined,
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player, SlideFrames } from '../src/deck/playback';
import { newAnim } from '../src/deck/animation';

const noop = () => undefined;
const ctx = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

describe('Triggers in the slide show', () => {
  it('a trigger that has not come in yet is not clicked, and is once it has', () => {
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = noop;
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('blank');
    const add = (x1: number) => (host.edit('s', () => host.addShape({ kind: 'rect', x1, y1: 60, x2: x1 + 70, y2: 140 } as never)) as { id: number }).id;
    const button = add(40), other = add(400);
    d.slides[0].anims = [
      newAnim({ kind: 'shape', id: button }, 'fade'),
      { ...newAnim({ kind: 'shape', id: other }, 'fade'), trigger: { kind: 'shape', id: button } },
    ];
    const p = new Player(document.createElement('canvas'), d);
    p.resize(1920, 1080, 1);
    // (the slide is drawn at twice its size: the button's middle is at 150, 200)
    p.show(0);
    expect(p.triggerAt(150, 200)).toBe(false);
    p.show(0, { atEnd: true });
    expect(p.triggerAt(150, 200)).toBe(true);
    // and a click away from it is no trigger
    expect(p.triggerAt(1500, 900)).toBe(false);
  });
});

describe('Drawing order in the slide show', () => {
  it('paints what is in front of an animated part over it, as its own picture', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('blank');
    const add = (x1: number) => (host.edit('s', () => host.addShape({ kind: 'rect', x1, y1: 60, x2: x1 + 70, y2: 140, fill: '#000000', filled: true } as never)) as { id: number }).id;
    const behind = add(40);
    add(60); add(500);
    const anims = [newAnim({ kind: 'shape', id: behind }, 'fade')];
    const doc = d.docOf(0);
    const f = new SlideFrames(d.page(0), doc, anims, 960, 540, 1, '#fff');
    let images = 0;
    const draw = new Proxy({}, { get: (_t, k) => (k === 'drawImage' ? () => { images++; } : noop), set: () => true }) as unknown as CanvasRenderingContext2D;
    f.draw(draw, 1);
    // the still page, the animated rectangle, and the two rectangles in front of it, in their order
    expect(images).toBe(1 + 3);
  });
  it('leaves what is behind the animated part on the still page', () => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('blank');
    const add = (x1: number) => (host.edit('s', () => host.addShape({ kind: 'rect', x1, y1: 60, x2: x1 + 70, y2: 140 } as never)) as { id: number }).id;
    add(40);
    const moving = add(300);
    const f = new SlideFrames(d.page(0), d.docOf(0), [newAnim({ kind: 'shape', id: moving }, 'fade')], 960, 540, 1, '#fff');
    let images = 0;
    const draw = new Proxy({}, { get: (_t, k) => (k === 'drawImage' ? () => { images++; } : noop), set: () => true }) as unknown as CanvasRenderingContext2D;
    f.draw(draw, 1);
    expect(images).toBe(2);
  });
});
