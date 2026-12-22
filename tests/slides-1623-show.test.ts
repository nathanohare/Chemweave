// @vitest-environment jsdom
//
// Morph starting from where a slide's animations left things, and a zoom coming back to a canvas
// slide that was looked around in. Only slide geometry (points on a 960 × 540 slide) and drawing
// calls are checked, no chemistry values.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The drawings painted, in order (each part of a slide is painted as a drawing of its own). */
const painted = vi.hoisted(() => ({ docs: [] as { doc: unknown; canvas: unknown }[] }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size: { w: number; h: number }; view?: { x1: number; y1: number; x2: number; y2: number } }) => {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const k = Math.min(w / p.size.w, h / p.size.h), x = (w - p.size.w * k) / 2, y = (h - p.size.h * k) / 2, v = p.view;
    const kv = v ? (k * p.size.w) / (v.x2 - v.x1) : k;
    return { x: x - (v?.x1 ?? 0) * kv, y: y - (v?.y1 ?? 0) * kv, k: kv };
  },
  drawDrawing: (ctx: { canvas?: unknown }, doc: unknown) => { painted.docs.push({ doc, canvas: ctx.canvas }); },
  drawCanvasUnder: () => undefined,
  drawScreen: () => undefined,
  drawKeyTitle: () => undefined,
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { MorphFrames, morphLook, Player, SlideFrames } from '../src/deck/playback';
import { newAnim, type Anim } from '../src/deck/animation';
import { ShowActions } from '../src/ui/show-actions';

const noop = () => undefined;
/** Everything drawn on each canvas: the call, its arguments and the fill color then. */
const calls = new Map<HTMLCanvasElement, { name: string; args: unknown[]; fill: unknown }[]>();
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = function (this: HTMLCanvasElement) {
  const list = calls.get(this) ?? [];
  calls.set(this, list);
  const state: Record<string, unknown> = { canvas: this, globalAlpha: 1 };
  return new Proxy(state, {
    get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: 6 * s.length }) : k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : (...a: unknown[]) => { list.push({ name: String(k), args: a, fill: t.fillStyle }); }),
    set: (t, k, v) => { t[k as string] = v; return true; },
  });
};


let host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  painted.docs = [];
  calls.clear();
  host = document.createElement('div');
  document.body.append(host);
  // (whether each plays is kept as a browser keeps it: jsdom plays nothing)
  const playing = new WeakSet<object>();
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: object) { return !playing.has(this); } });
  HTMLMediaElement.prototype.play = function () { playing.add(this); return Promise.resolve(); };
  HTMLMediaElement.prototype.pause = function () { playing.delete(this); };
});
afterEach(() => { host.remove(); vi.useRealTimers(); });

const SIZE = { w: 960, h: 540 };
const page = { size: SIZE } as never;
const RECT = { kind: 'geo', geo: 'rect', filled: true, fillColor: '#0000ff' };

/** A slide with one shape 100 points square at (100, 100), and the same shape on the next slide at (500, 300). */
function slides(anims: (id: number) => Anim[], text?: (d: Doc) => number, next: object = {}, first: object = {}) {
  const make = (x: number, y: number, own: object) => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Add', () => { id = text ? text(doc) : doc.addShape({ ...RECT, x1: x, y1: y, x2: x + 100, y2: y + 100, ...own } as never).id; });
    return { doc, id };
  };
  const a = make(100, 100, first), b = make(500, 300, next), list = anims(a.id);
  return new MorphFrames(page, a.doc, morphLook(a.doc, list, list.length, undefined, SIZE), page, b.doc, 960, 540, 1, null);
}

/** What the morph draws over the two backgrounds `p` of the way: each picture's middle, width, turn (degrees) and see-through. */
function drawn(m: MorphFrames, p: number) {
  const out: { x: number; y: number; w: number; rot: number; alpha: number; canvas: HTMLCanvasElement }[] = [];
  let at = { x: 0, y: 0, rot: 0 };
  const kept: (typeof at)[] = [];
  const ctx: Record<string, unknown> = {
    globalAlpha: 1, setTransform: noop, beginPath: noop, rect: noop, clip: noop,
    save: () => { kept.push(at); }, restore: () => { at = kept.pop()!; },
    translate: (x: number, y: number) => { at = { ...at, x: at.x + x, y: at.y + y }; },
    rotate: (r: number) => { at = { ...at, rot: (r * 180) / Math.PI }; },
    drawImage: (canvas: HTMLCanvasElement, x: number, y: number, w?: number, h?: number) => {
      if (w !== undefined) out.push({ x: at.x + x + w / 2, y: at.y + y + h! / 2, w, rot: at.rot, alpha: ctx.globalAlpha as number, canvas });
    },
  };
  m.draw(ctx as never, p);
  return out;
}

describe('Morph from a slide whose animations moved things', () => {
  const on = (effect: Parameters<typeof newAnim>[1], more: Partial<Anim> = {}) => (id: number): Anim[] => [{ ...newAnim({ kind: 'shape', id }, effect), ...more }];

  it('starts where a motion path left a shape', () => {
    // half the slide to the right, a tenth of it down
    const m = slides(on('path', { path: 'M 0 0 L 0.5 0.1 E' }));
    const [first] = drawn(m, 0);
    expect([first.x, first.y]).toEqual([150 + 480, 150 + 54]);
    const [last] = drawn(m, 1);
    expect([last.x, last.y]).toEqual([550, 350]);
  });

  it('starts at the size Grow/Shrink left a shape, and ends at its size on the next slide', () => {
    const plain = drawn(slides(() => []), 0)[0], m = slides(on('grow', { scale: 2 }));
    const [first] = drawn(m, 0);
    expect(first.w).toBeCloseTo(2 * plain.w, 6);
    expect([first.x, first.y]).toEqual([150, 150]);
    expect(drawn(m, 1)[0].w).toBeCloseTo(plain.w, 6);
  });

  it('starts at the turn Spin left a shape, not taking a whole turn back', () => {
    const m = slides(on('spin', { turn: 90 }));
    expect(drawn(m, 0)[0].rot).toBeCloseTo(90, 6);
    expect(drawn(m, 1)[0].rot).toBeCloseTo(0, 6);
    expect(drawn(slides(on('spin', { turn: 360 })), 0)[0].rot).toBe(0);
  });

  it('ends as turned and as big as the next slide has the shape, its own turn there counted once', () => {
    const plain = drawn(slides(() => []), 0)[0];
    // Spin 90 degrees, and the next slide has it turned 90: no turn left to make
    const m = slides(on('spin', { turn: 90 }), undefined, { rot: 90 });
    expect(drawn(m, 0)[0].rot).toBeCloseTo(90, 6);
    // (the second slide's picture has the turn in it)
    for (const p of [0.6, 1]) expect(drawn(m, p)[0].rot, String(p)).toBeCloseTo(0, 6);
    // from 30 to 60, both set on the slides: each picture turned by what it lacks, none stretched to the other's upright box
    const s = slides(() => [], undefined, { rot: 60 }, { rot: 30 });
    const first = drawn(s, 0)[0], last = drawn(s, 1)[0], half = drawn(s, 0.5)[0];
    expect([first.rot, last.rot]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6)]);
    // (0.6875 of the way at half time, as it eases: turned 50.625 in all, 60 of it in the picture)
    expect(half.rot).toBeCloseTo(-9.375, 6);
    expect(first.w).toBeGreaterThan(1.2 * plain.w);
    expect(half.w).toBeCloseTo(last.w, 6);
  });

  it('is as see-through on the way as both slides have it, when Transparency did on one what is set on the other', () => {
    const m = slides(on('transparency', { opacity: 0.75 }), undefined, { transparency: 0.75 });
    expect(drawn(m, 0)[0].alpha).toBeCloseTo(0.25, 6);
    const [a, b] = drawn(m, 0.5);
    // (the second's picture has it already)
    expect([a.alpha, b.alpha]).toEqual([expect.closeTo(0.3125 * 0.25, 6), expect.closeTo(0.6875, 6)]);
    expect(drawn(m, 1)[0].alpha).toBeCloseTo(1, 6);
  });

  it('shows a shape whose fill is set all the way see-through, with its outline and text, all the way', () => {
    // both slides
    const m = slides(() => [], undefined, { transparency: 1 }, { transparency: 1 });
    for (const p of [0, 0.5, 1]) expect(drawn(m, p).map((q) => q.alpha), String(p)).toEqual([1]);
    // to and from a filled one: they cross-fade, and nothing is gone at either end
    for (const [a, b] of [[{ transparency: 1 }, {}], [{}, { transparency: 1 }]]) {
      const f = slides(() => [], undefined, b, a);
      expect(drawn(f, 0)[0].alpha).toBeCloseTo(1, 6);
      const mid = drawn(f, 0.5);
      expect(mid[0].alpha + mid[1].alpha).toBeCloseTo(1, 6);
      expect(drawn(f, 1).at(-1)!.alpha).toBeCloseTo(1, 6);
    }
    // (and as see-through as an animation left it)
    expect(drawn(slides(on('transparency', { opacity: 0.75 }), undefined, { transparency: 1 }, { transparency: 1 }), 0)[0].alpha).toBeCloseTo(0.25, 6);
  });

  it('paints paragraphs flown far apart on a canvas a browser can make', () => {
    const m = slides((id) => [{ ...newAnim({ kind: 'caption', id, para: 1 } as never, 'path'), path: 'M 0 0 L 20 20 E' }], (d) =>
      d.addCaption({ x: 100, y: 100, runs: [{ text: 'First\nSecond' }], justify: 'left' } as never).id);
    for (const q of drawn(m, 0)) expect(q.canvas.width * q.canvas.height).toBeLessThanOrEqual(16e6);
  });

  it('starts in the color Color Change left a shape, which fades to its color on the next slide', () => {
    painted.docs = [];
    const m = slides(on('colour', { color: '#ff0000' }));
    const fills = painted.docs.flatMap((p) => [...(p.doc as Doc).shapes.values()].map((s) => s.fillColor));
    expect(fills).toEqual(['#ff0000', '#0000ff']);
    const mid = drawn(m, 0.5);
    expect(mid).toHaveLength(2);
    expect(mid[0].alpha + mid[1].alpha).toBeCloseTo(1, 6);
  });

  it('starts as see-through as Transparency left a shape', () => {
    const m = slides(on('transparency', { opacity: 0.75 }));
    expect(drawn(m, 0)[0].alpha).toBeCloseTo(0.25, 6);
    expect(drawn(m, 1)[0].alpha).toBe(1);
  });

  it('starts from a text box whose paragraphs were moved one by one with each where it was left', () => {
    const m = slides((id) => [{ ...newAnim({ kind: 'caption', id, para: 1 } as never, 'path'), path: 'M 0 0 L 0.5 0 E' }], (d) =>
      d.addCaption({ x: 100, y: 100, runs: [{ text: 'First\nSecond' }], justify: 'left' } as never).id);
    const from = (m as unknown as { from: { box: { x1: number; x2: number } }[] }).from;
    expect(from).toHaveLength(1);
    // (wide enough for the first where it was, and the second half a slide to the right)
    expect(from[0].box.x1).toBeLessThan(100);
    expect(from[0].box.x2).toBeGreaterThan(580);
  });
});

describe('Coming back from a zoom to a canvas slide', () => {
  it('shrinks into the zoom\'s box as its keyframe shows it, not as the moved view did', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addCanvasSlide();
    d.addSlide('blank');
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    const doc = d.docOf(1);
    doc.edit('Add', () => {
      // (wide enough to look round as far as the test does)
      doc.addShape({ kind: 'rect', x1: -1500, y1: -900, x2: -1400, y2: -800 } as never);
      doc.addShape({ kind: 'rect', x1: 500, y1: 100, x2: 600, y2: 200, filled: true, link: `#slide=${d.slides[2].id}`, zoom: { back: true } } as never);
    });
    const zoomed = vi.fn();
    const a = new ShowActions(d, p, canvas, { go: noop, next: noop, prev: noop, end: noop, open: noop, zoomed });
    p.show(1);
    p.panBy(-400, 0);
    expect(a.click(150, 150)).toBe(true);
    const box = () => (p as unknown as { moving: { zoom?: { rect: { x1: number; x2: number } } } | null }).moving?.zoom?.rect;
    // (in: from where it was clicked)
    expect(box()!.x1).toBeCloseTo(100, 3);
    vi.advanceTimersByTime(3000);
    expect(p.i).toBe(2);
    expect(p.beforeNextSlide()).toBe(true);
    expect(p.i).toBe(1);
    expect([box()!.x1, box()!.x2]).toEqual([500, 600]);
    // (the audience's window is told which zoom, to find its box itself)
    expect(zoomed.mock.calls[1][4]).toBe([...doc.shapes.keys()][1]);
  });
});

describe('Color Change on something see-through', () => {
  it('ends in the new color alone, as see-through as Transparency made it', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Add', () => { id = doc.addShape({ ...RECT, x1: 100, y1: 100, x2: 200, y2: 200 } as never).id; });
    const to = { kind: 'shape' as const, id };
    const frames = new SlideFrames(page, doc, [{ ...newAnim(to, 'transparency'), opacity: 0.5 }, { ...newAnim(to, 'colour'), color: '#ff0000', duration: 1 }], 960, 540, 1, null);
    const alphas = (done: number, t = -1) => {
      const out: number[] = [], own: Record<string, unknown> = { globalAlpha: 1, drawImage: () => { out.push(own.globalAlpha as number); } };
      frames.draw(new Proxy(own, { get: (o, k) => (k in o ? o[k as string] : noop), set: (o, k, v) => { o[k as string] = v; return true; } }) as never, done, t);
      return out.slice(-2);
    };
    // (the last picture drawn is the new color's; before it, the slide behind)
    expect(alphas(2)).toEqual([1, 0.5]);
    // half way, the two together are as see-through as either alone
    const [was, now] = alphas(1, 0.5);
    expect(1 - (1 - was) * (1 - now)).toBeCloseTo(0.5, 6);
  });
});

describe('A zoom picture that is turned and spun', () => {
  it('shrinks into the upright box around its own corners', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Add', () => { id = doc.addShape({ ...RECT, x1: 100, y1: 100, x2: 260, y2: 190, rot: 45 } as never).id; });
    const at = { x: 0, y: 0, k: 1 };
    const frames = new SlideFrames(page, doc, [{ ...newAnim({ kind: 'shape', id }, 'spin'), turn: 45 }], 960, 540, 1, null);
    Object.assign(frames, { at });
    const b = frames.boxShown(doc.shapes.get(id)!, 1);
    // (turned 90 degrees in all: 90 wide and 160 high, about its middle)
    expect([b.x2 - b.x1, b.y2 - b.y1]).toEqual([expect.closeTo(90, 4), expect.closeTo(160, 4)]);
    expect((b.x1 + b.x2) / 2).toBeCloseTo(180, 4);
  });
});
