// @vitest-environment jsdom
//
// Slide show fixes from outside reviews (medium items of coordination issues for slides and
// presenting): a video hidden in the Selection Pane neither shows nor plays; an object that a
// motion path brings onto the slide from off it is drawn as it comes on; looping media go round
// again when the file itself ends; and Presenter View mutes media already playing when the
// audience's window opens (and unmutes them when it closes).
// Only the player's own state is checked (no chemistry values).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { PresenterView } from '../src/ui/presenter-view';

const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAHnOcQAAAAABJRU5ErkJggg==';
const VIDEO = 'data:video/mp4;base64,AAAA';

/** The clipping rectangles asked for on every canvas (width, height). */
const rects: [number, number, number, number][] = [];
const ctx = new Proxy({}, {
  get: (_t, k: string) => (k === 'rect' ? (x: number, y: number, w: number, h: number) => { rects.push([x, y, w, h]); } : () => undefined),
  set: () => true,
});
beforeEach(() => {
  rects.length = 0;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function deckOf(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  return d;
}

describe('a video hidden in the Selection Pane', () => {
  it('is not placed or played in the show, nor a hidden sound', () => {
    const d = deckOf();
    const doc = d.docOf(0);
    doc.edit('media', () => {
      doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: DOT, px: { w: 1, h: 1 }, video: { src: VIDEO } } as never);
      doc.addShape({ kind: 'picture', x1: 300, y1: 10, x2: 500, y2: 120, src: DOT, px: { w: 1, h: 1 }, video: { src: VIDEO }, hidden: true } as never);
      doc.addShape({ kind: 'picture', x1: 600, y1: 10, x2: 640, y2: 50, src: DOT, px: { w: 1, h: 1 }, video: { src: 'data:audio/mpeg;base64,AAAA', audio: true, hide: true }, hidden: true } as never);
    });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, null);
    expect(f.videoSpots(0)).toHaveLength(1);
    expect(f.hiddenSpots).toHaveLength(0);
  });
});

describe('an object a motion path brings onto the slide', () => {
  it('is painted whole on its layer, though it starts off the slide', () => {
    const d = deckOf();
    const doc = d.docOf(0);
    const id = doc.edit('box', () => doc.addShape({ kind: 'rect', x1: -300, y1: 200, x2: -200, y2: 280, filled: true } as never)).id;
    const made: HTMLCanvasElement[] = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
      const el = create(tag, o);
      if (tag === 'canvas') made.push(el as HTMLCanvasElement);
      return el;
    }) as typeof document.createElement);
    const path = { ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 500 0 E' };
    new SlideFrames(d.page(0), doc, [path], 960, 540, 1, null);
    const layer = made.find((c) => c.width < 960 || c.height < 540)!;
    // 100 × 80 points (plus room round it) at 960 / the slide's width, not one pixel
    expect(layer.width).toBeGreaterThan(50);
    // and its clip is the part's box, not the slide (which it is outside of)
    expect(rects.some(([, , w, h]) => w > 50 && h > 50)).toBe(true);
  });

  it('is painted whole when it starts more than a screen off the slide', () => {
    const d = deckOf();
    const doc = d.docOf(0);
    const id = doc.edit('box', () => doc.addShape({ kind: 'rect', x1: -1300, y1: 200, x2: -1200, y2: 280, filled: true } as never)).id;
    const made: HTMLCanvasElement[] = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, o?: ElementCreationOptions) => {
      const el = create(tag, o);
      if (tag === 'canvas') made.push(el as HTMLCanvasElement);
      return el;
    }) as typeof document.createElement);
    new SlideFrames(d.page(0), doc, [{ ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 1500 0 E' }], 960, 540, 1, null);
    expect(made.find((c) => c.width < 960 || c.height < 540)!.width).toBeGreaterThan(50);
  });

  it('is still cut to the slide when it does not move', () => {
    const d = deckOf();
    const doc = d.docOf(0);
    const id = doc.edit('box', () => doc.addShape({ kind: 'rect', x1: -300, y1: 200, x2: -200, y2: 280, filled: true } as never)).id;
    new SlideFrames(d.page(0), doc, [newAnim({ kind: 'shape', id }, 'fade')], 960, 540, 1, null);
    expect(rects.every(([, , w]) => w === 0)).toBe(true);
  });
});

describe('media in the show', () => {
  function setup(video: Record<string, unknown>) {
    const playing = new WeakSet<object>();
    const plays: HTMLMediaElement[] = [];
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get() { return !playing.has(this); } });
    HTMLMediaElement.prototype.play = function () { playing.add(this); plays.push(this); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function () { playing.delete(this); };
    const host = document.createElement('div');
    document.body.append(host);
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const d = deckOf();
    const doc = d.docOf(0);
    doc.edit('video', () => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: DOT, px: { w: 1, h: 1 }, video: { src: VIDEO, ...video } } as never));
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    return { host, p, plays, playing };
  }

  it('plays a looping video again when its file ends', () => {
    const { host, p, plays, playing } = setup({});
    p.show(0);
    const el = host.querySelector('video')!;
    expect(plays).toHaveLength(1);
    // the file's own end pauses it, then says it ended
    playing.delete(el);
    el.dispatchEvent(new Event('ended'));
    vi.advanceTimersByTime(100);
    expect(plays).toHaveLength(2);
    expect(el.paused).toBe(false);
    p.stop();
    host.remove();
  });

  it('leaves one set to play once stopped at its end', () => {
    const { host, p, plays, playing } = setup({ once: true });
    p.show(0);
    const el = host.querySelector('video')!;
    playing.delete(el);
    el.dispatchEvent(new Event('ended'));
    vi.advanceTimersByTime(100);
    expect(plays).toHaveLength(1);
    p.stop();
    host.remove();
  });

  it('mutes media already playing when the show is made quiet, and lets them be heard again', () => {
    const { host, p } = setup({});
    p.show(0);
    const el = host.querySelector('video')!;
    expect(el.muted).toBe(false);
    p.quiet = true;
    expect(el.muted).toBe(true);
    p.quiet = false;
    expect(el.muted).toBe(false);
    p.stop();
    host.remove();
  });

  it('does not start a looping video again once it was let go', () => {
    const { host, p, plays, playing } = setup({});
    p.show(0);
    const el = host.querySelector('video')!;
    p.stop();
    playing.delete(el);
    el.dispatchEvent(new Event('ended'));
    expect(plays).toHaveLength(1);
    host.remove();
  });

  it('keeps a video set to Mute muted when the show is heard again', () => {
    const { host, p } = setup({ mute: true });
    p.show(0);
    const el = host.querySelector('video')!;
    p.quiet = true;
    p.quiet = false;
    expect(el.muted).toBe(true);
    p.stop();
    host.remove();
  });
});

describe('Presenter View and the audience window', () => {
  it('hears media again when the audience window closes, and not when one loads again', () => {
    const d = deckOf();
    const player = { quiet: true, order: null, noAnimation: false, useTimings: false, noNarration: false, i: 0, done: 0, settle: () => undefined };
    const fake = { deck: d, player, link: { send: () => undefined }, ink: null, blank: null, audience: 'window', audienceWin: null, update: () => undefined };
    const heard = (PresenterView.prototype as unknown as { heard(m: unknown): void }).heard;
    heard.call(fake, { kind: 'bye' });
    expect(player.quiet).toBe(false);
    heard.call(fake, { kind: 'hello' });
    expect(player.quiet).toBe(true);
  });
});
