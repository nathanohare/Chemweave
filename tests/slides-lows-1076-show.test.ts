// @vitest-environment jsdom
//
// Slide show lows: links, triggers and compound numbers where objects lie over each other, and a transition begun
// under a black screen. Each test fails before its fix. Only slide geometry is checked (points on a 960 × 540
// slide), no chemistry values.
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

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player, SlideFrames } from '../src/deck/playback';
import { newAnim } from '../src/deck/animation';

const noop = () => undefined;
/** Which canvas each one was last drawn from (drawImage). */
const from = new Map<HTMLCanvasElement, unknown[]>();
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = function (this: HTMLCanvasElement) {
  return new Proxy({}, {
    get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'measureText' ? (s: string) => ({ width: s.length * 8 }) : k === 'drawImage' ? (src: unknown) => { from.set(this, [...(from.get(this) ?? []), src]); } : noop),
    set: () => true,
  });
};

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('blank');
  d.go(0);
  return d;
}
const framesOf = (d: Deck, anims: ReturnType<typeof newAnim>[] = []) => new SlideFrames(d.page(0), d.docOf(0), anims, 960, 540, 1, '#fff');

describe('Slide show ▸ links that lie over each other', () => {
  const text = (doc: Doc, link: string) => doc.addCaption({ x: 110, y: 150, runs: [{ text: 'A linked line of text', size: 24, link }], justify: 'left' });
  /** A point on the text. */
  const on = [130, 145] as const;

  it('a click on linked text in front of a linked shape opens the text\'s link', () => {
    const d = deckOf(1), doc = d.docOf(0);
    doc.edit('s', () => {
      doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true, link: 'https://example.org/shape' } as never);
      text(doc, 'https://example.org/text');
    });
    const f = framesOf(d);
    expect(f.linkAt(...on, 0)).toBe('https://example.org/text');
    expect(f.shapeActionAt(...on, 0)).toBeNull();
    // (beside the text the shape's own)
    expect(f.shapeActionAt(390, 190, 0)?.link).toBe('https://example.org/shape');
  });

  it('a click where two linked texts lie over each other opens the one in front', () => {
    const d = deckOf(1), doc = d.docOf(0);
    doc.edit('s', () => { text(doc, 'https://example.org/back'); text(doc, 'https://example.org/front'); });
    expect(framesOf(d).linkAt(...on, 0)).toBe('https://example.org/front');
  });
});

describe('Slide show ▸ something drawn over what a click acts on', () => {
  const over = { kind: 'rect', x1: 90, y1: 90, x2: 250, y2: 210, filled: true };

  it('a trigger under a filled shape is not set off through it', () => {
    const d = deckOf(1), doc = d.docOf(0);
    let button = 0, target = 0;
    doc.edit('s', () => {
      button = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true } as never).id;
      target = doc.addShape({ kind: 'oval', x1: 600, y1: 100, x2: 700, y2: 200, filled: true } as never).id;
      doc.addShape(over as never);
    });
    const f = framesOf(d, [{ ...newAnim({ kind: 'shape', id: target }, 'fade'), trigger: { kind: 'shape', id: button } }]);
    expect(f.triggerAt(350, 150, new Map(), 0)).not.toBeNull();
    expect(f.triggerAt(150, 150, new Map(), 0)).toBeNull();
  });

  it('a compound number under a filled shape is not opened through it', () => {
    const d = deckOf(1), doc = d.docOf(0);
    doc.edit('s', () => { doc.addCaption({ x: 110, y: 150, runs: [{ text: '12a', size: 24 }], justify: 'left' }); });
    expect(framesOf(d).textAt(112, 145, () => true, 0)).not.toBeNull();
    // (sent in front of the text, as Format > Order does)
    doc.edit('o', () => { const s = doc.addShape(over as never); doc.updateShape(s.id, { stack: 2 }); for (const c of doc.captions.values()) doc.updateCaption(c.id, { stack: 1 }); });
    expect(framesOf(d).textAt(112, 145, () => true, 0)).toBeNull();
  });
});

describe('Slide show ▸ a sound\'s icon and a video', () => {
  const media = (doc: Doc, audio: boolean) => doc.addShape({ kind: 'picture', src: 'data:image/png;base64,AA==', x1: 100, y1: 100, x2: 400, y2: 200, video: { src: 'data:video/mp4;base64,AA==', ...(audio ? { audio: true } : {}) } } as never);
  const spot = (audio: boolean, under: boolean) => {
    const d = deckOf(1), doc = d.docOf(0);
    const cover = () => doc.addShape({ kind: 'rect', x1: 90, y1: 90, x2: 250, y2: 210, filled: true, z: under ? 1 : -1 } as never);
    doc.edit('s', () => { if (!under) cover(); media(doc, audio); if (under) cover(); });
    (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
    const p = new Player(document.createElement('canvas'), d);
    p.resize(960, 540, 1);
    p.show(0);
    // (at the part covered, and beside it)
    const got = [p.mediaAt(150, 150), p.mediaAt(350, 150)];
    p.stop();
    return got;
  };

  it('a sound\'s icon under a filled shape is not played through it', () => {
    expect(spot(true, true)).toEqual([false, true]);
    expect(spot(true, false)).toEqual([true, true]);
  });

  it('a video, which plays over everything on the slide, still takes the click', () => {
    expect(spot(false, true)).toEqual([true, true]);
  });
});

describe('Slide show ▸ a transition begun under a black screen', () => {
  it('goes from the slide that was showing, not from the black screen', () => {
    const d = deckOf(2);
    d.slides[1].transition = { kind: 'fade', dur: 1 } as never;
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    p.show(0);
    const start = () => { p.show(1, { transition: true }); return from.get((p as unknown as { moving: { from: HTMLCanvasElement } }).moving.from)!; };
    // (with no screen over the show, what is on its canvas)
    expect(start()).toEqual([canvas]);
    p.show(0);
    p.cover = noop;
    expect(start()).not.toContain(canvas);
    // (nor when the slide's pictures were let go meanwhile, as a window of another size does)
    p.cover = null;
    p.show(0);
    p.cover = noop;
    p.resize(480, 270, 1);
    expect(start()).not.toContain(canvas);
    expect(from.get((p as unknown as { moving: { from: HTMLCanvasElement } }).moving.from)).toBeTruthy();
    p.stop();
    canvas.remove();
  });
});
