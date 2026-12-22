// @vitest-environment jsdom
//
// [A] batch 1509, the slide show: looking round a canvas slide, timed slides, videos through camera
// moves, Morph with animations, and Color Change. Each test fails before its fix. Only slide geometry
// (points on a 960 × 540 slide) and drawing calls are checked, no chemistry values.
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

import { Doc, type Shape } from '../src/model';
import { Deck } from '../src/deck/deck';
import { MorphFrames, Player, SlideFrames } from '../src/deck/playback';
import { newAnim, slideParts, type Anim } from '../src/deck/animation';
import { ShowInk } from '../src/ui/show-ink';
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

const docsPainted = () => painted.docs.map((p) => p.doc as Doc);
const shapesPainted = () => docsPainted().flatMap((d) => [...d.shapes.values()]);
const LINK = 'https://example.org/';
const VIDEO = { kind: 'picture', src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } };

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

/** A deck: an ordinary slide, a canvas slide with two keyframes (the second 2,000 pt to the right), and an ordinary slide; its show at 960 × 540 (a pixel a point). */
function canvasShow(after?: number) {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addCanvasSlide();
  const c = d.slides[1].canvas!;
  d.setCanvas({ ...c, keys: [...c.keys, { id: 2, x: 2000, y: 0, zoom: 1 }] }, 'Add keyframe', 1);
  d.addSlide('blank');
  if (after !== undefined) d.slides[1].transition = { kind: 'none', dur: 0, advanceAfter: after } as never;
  const canvas = document.createElement('canvas');
  host.append(canvas);
  const p = new Player(canvas, d);
  p.resize(960, 540, 1);
  const add = (s: object) => { let id = 0; d.docOf(1).edit('Add', () => { id = d.docOf(1).addShape(s as never).id; }); return id; };
  // (wide enough to look round as far as the tests do)
  add({ kind: 'rect', x1: -1500, y1: -900, x2: -1400, y2: -800 });
  return { d, p, canvas, add };
}

describe('Looking around a canvas slide in the show', () => {
  it('a button moved into the black bar beside the slide, where it does not show, takes no click there', () => {
    const { p, add } = canvasShow();
    p.resize(1160, 540, 1);
    add({ kind: 'rect', x1: 20, y1: 100, x2: 120, y2: 200, filled: true, link: LINK });
    p.show(1);
    // (a bar 100 pixels wide on each side)
    expect(p.actionAt(170, 150)?.link).toBe(LINK);
    p.panBy(-100, 0);
    expect(p.actionAt(70, 150)).toBeNull();
    expect(p.linkAt(70, 150)).toBeNull();
    expect(p.actionAt(110, 150)?.link).toBe(LINK);
  });

  it('a link is clicked where the moved view shows it, not where it was', () => {
    const { p, add } = canvasShow();
    add({ kind: 'rect', x1: 500, y1: 100, x2: 600, y2: 200, filled: true, link: LINK });
    p.show(1);
    expect(p.actionAt(550, 150)?.link).toBe(LINK);
    p.panBy(-400, 0);
    expect(p.actionAt(550, 150)).toBeNull();
    const got = p.actionAt(150, 150)!;
    expect(got.link).toBe(LINK);
    // (the box a zoom grows from is where it shows too)
    expect(got.rect!.x1).toBeCloseTo(100, 3);
    expect(got.rect!.x2).toBeCloseTo(200, 3);
  });

  it('a video moves with the canvas, and is clicked where it shows', () => {
    const { p, add } = canvasShow();
    add({ ...VIDEO, x1: 500, y1: 100, x2: 600, y2: 200 });
    p.show(1);
    const v = host.querySelector('video')!;
    expect(parseFloat(v.style.left)).toBeCloseTo(500, 3);
    p.panBy(-400, 0);
    expect(parseFloat(v.style.left)).toBeCloseTo(100, 3);
    expect(p.mediaAt(550, 150)).toBe(false);
    expect(p.mediaAt(150, 150)).toBe(true);
    // zoomed in to twice the size about the top left corner of the screen
    p.zoomAt(2, 0, 0);
    expect(parseFloat(v.style.left)).toBeCloseTo(200, 3);
    expect(parseFloat(v.style.width)).toBeCloseTo(200, 3);
    // and back in its place once the view is
    p.lookBack();
    vi.advanceTimersByTime(1000);
    expect(parseFloat(v.style.left)).toBeCloseTo(500, 3);
    expect(host.querySelector('video')).toBe(v);
  });

  it('a video dragged past the edge of the slide is cut off there, as the drawing is', () => {
    const { p, canvas, add } = canvasShow();
    // (the show in a window wider than the slide: 100 px of black at each side)
    p.resize(1160, 540, 1);
    add({ ...VIDEO, x1: 10, y1: 100, x2: 110, y2: 200 });
    p.show(1);
    const v = host.querySelector('video')!;
    expect(v.style.clipPath).toBe('');
    p.panBy(-60, 0);
    expect(canvas.isConnected).toBe(true);
    // (the video's left edge is now at 50, half of it over the black: cut 50 px in)
    expect(parseFloat(v.style.left)).toBeCloseTo(50, 3);
    expect(v.style.clipPath).toMatch(/^polygon\(50(\.0)?px /);
  });

  it('a trigger is clicked where the moved view shows it', () => {
    const { d, p, add } = canvasShow();
    const button = add({ kind: 'rect', x1: 500, y1: 100, x2: 600, y2: 200, filled: true });
    const other = add({ kind: 'rect', x1: 100, y1: 400, x2: 200, y2: 500, filled: true });
    d.slides[1].anims = [...(d.slides[1].anims ?? []), { ...newAnim({ kind: 'shape', id: other }, 'fade'), trigger: { kind: 'shape', id: button } }];
    p.show(1);
    p.panBy(-400, 0);
    expect(p.triggerAt(550, 150)).toBe(false);
    expect(p.triggerAt(150, 150)).toBe(true);
  });

  it('a compound number clicked in the moved view takes the view to the compound', () => {
    const { d, p } = canvasShow();
    const doc = d.docOf(1);
    doc.edit('Add', () => {
      doc.addCaption({ x: 2300, y: 200, justify: 'left', runs: [{ text: '7' }] } as never);
      doc.addCaption({ x: 1000, y: 200, justify: 'left', runs: [{ text: '7' }] } as never);
    });
    p.show(1);
    p.panBy(-600, 0);
    expect(p.compoundAt(402, 197)).toBe(1);
    p.flyTo(1);
    vi.advanceTimersByTime(3000);
    expect(p.freeView).toBeNull();
    expect(p.key).toBe(1);
  });

  it('a zoom played from the moved view gives the audience\'s window its place on the slide', () => {
    const { d, p, canvas, add } = canvasShow();
    add({ kind: 'rect', x1: 500, y1: 100, x2: 600, y2: 200, filled: true, link: `#slide=${d.slides[2].id}`, zoom: {} });
    const zoomed = vi.fn();
    const a = new ShowActions(d, p, canvas, { go: noop, next: noop, prev: noop, end: noop, open: noop, zoomed });
    p.show(1);
    p.panBy(-400, 0);
    expect(a.click(150, 150)).toBe(true);
    const [i, rect, out, at] = zoomed.mock.calls[0] as [number, { x1: number }, boolean, { x: number; k: number }];
    expect([i, out]).toEqual([2, false]);
    expect((rect.x1 - at.x) / at.k).toBeCloseTo(500, 3);
  });

  it('ink is kept on the canvas where it was drawn in the moved view, and moves with the canvas', () => {
    const { p, canvas } = canvasShow();
    const ink = new ShowInk(host, canvas, { slide: () => p.i, place: () => p.slidePlace });
    p.onChange = () => ink.paint();
    p.show(1);
    p.panBy(-400, 0);
    ink.use('pen');
    const pen = host.querySelector('.show-ink')! as HTMLCanvasElement;
    const at = (type: string, x: number, y: number) => {
      const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: 1, bubbles: true });
      Object.defineProperty(e, 'pointerId', { value: 1 });
      pen.dispatchEvent(e);
    };
    at('pointerdown', 100, 100);
    at('pointermove', 200, 100);
    at('pointerup', 200, 100);
    // (what showed at 100 on the screen is 500 along the canvas)
    const pts = ink.all().get(1)![0].pts;
    expect(pts[0].x).toBeCloseTo(500, 3);
    expect(pts[1].x).toBeCloseTo(600, 3);
    // as the view glides back the ink is painted again on the way, not only at the end
    const paint = vi.spyOn(ink, 'paint');
    p.lookBack();
    vi.advanceTimersByTime(300);
    expect(p.freeView).not.toBeNull();
    expect(paint.mock.calls.length).toBeGreaterThan(3);
    ink.remove();
  });
});

describe('A timed canvas slide', () => {
  it('goes on by itself when its time ran out while the canvas was looked round', () => {
    const { d, p } = canvasShow(10);
    d.slides[1].anims = [];
    p.show(1);
    vi.advanceTimersByTime(8000);
    p.panBy(-300, 0);
    vi.advanceTimersByTime(2100);
    expect(p.i).toBe(1);
    // (the glide back, then on)
    vi.advanceTimersByTime(1500);
    expect(p.i).toBe(2);
  });

  /** On the canvas slide, its time up, in the middle of its last click's move. */
  const inLastMove = () => {
    const s = canvasShow(0.2);
    s.p.show(1);
    vi.advanceTimersByTime(50);
    s.p.next();
    vi.advanceTimersByTime(300);
    expect([s.p.i, s.p.busy, s.p.done]).toEqual([1, true, 0]);
    return s;
  };

  it('dragged during its last move is looked round, without an error or a jump to the next slide', () => {
    const { p } = inLastMove();
    expect(p.panBy(-100, 0)).toBe(true);
    expect(p.i).toBe(1);
    expect(p.lookingRound).toBe(true);
    // (and goes on once the look round is over)
    p.next();
    vi.advanceTimersByTime(1000);
    expect(p.i).toBe(2);
  });

  it('flies to a keyframe picked during its last move', () => {
    const { p } = inLastMove();
    p.flyTo(0);
    expect(p.i).toBe(1);
    expect(p.lookingAway).toBe(0);
  });

  it('stays on the slide when that flight ends, for its time again', () => {
    const { p } = inLastMove();
    p.flyTo(0);
    vi.advanceTimersByTime(100);
    // (the flight cut short: the slide's time, up before it, has begun again)
    p.flyTo(1);
    expect(p.i).toBe(1);
    expect((p as unknown as { timeUp: boolean }).timeUp).toBe(false);
  });

  it('goes back from itself, not from the next slide, when Back is pressed during its last move', () => {
    const { p } = inLastMove();
    p.prev();
    expect(p.i).toBe(1);
    expect(p.done).toBe(0);
  });
});

describe('Videos on a canvas slide while its view moves', () => {
  const playing = () => {
    const s = canvasShow();
    s.add({ ...VIDEO, x1: 100, y1: 100, x2: 200, y2: 200 });
    s.p.show(1);
    const v = host.querySelector('video')!;
    expect(v.paused).toBe(false);
    v.currentTime = 7;
    return { ...s, v };
  };

  it('play on, only hidden, through a jump to another keyframe', () => {
    const { p, v } = playing();
    p.flyTo(1);
    vi.advanceTimersByTime(200);
    expect(p.busy).toBe(true);
    expect(v.isConnected).toBe(true);
    expect(v.style.visibility).toBe('hidden');
    vi.advanceTimersByTime(4000);
    expect(p.busy).toBe(false);
    expect(host.querySelector('video')).toBe(v);
    expect([v.paused, v.currentTime, v.style.visibility]).toEqual([false, 7, '']);
  });

  it('play on through Back, and hide while a click moves the view', () => {
    const { p, v } = playing();
    p.next();
    vi.advanceTimersByTime(300);
    expect(p.busy).toBe(true);
    expect(v.style.visibility).toBe('hidden');
    vi.advanceTimersByTime(4000);
    expect([p.done, v.style.visibility]).toEqual([1, '']);
    p.prev();
    vi.advanceTimersByTime(100);
    expect(v.style.visibility).toBe('hidden');
    vi.advanceTimersByTime(4000);
    expect([p.done, v.isConnected, v.paused, v.currentTime, v.style.visibility]).toEqual([0, true, false, 7, '']);
  });
});

/** Two ordinary slides, the second coming in with Morph; `on` puts things on a slide. */
function morphShow() {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  d.addSlide('blank');
  d.slides[1].transition = { kind: 'morph', dur: 1 } as never;
  d.go(0);
  const on = (i: number, f: (doc: Doc) => { id: number }) => { let id = 0; const doc = d.docOf(i); doc.edit('Add', () => { id = f(doc).id; }); return id; };
  const box = (i: number, x1: number, more: object = {}) => on(i, (doc) => doc.addShape({ kind: 'rect', x1, y1: 100, x2: x1 + 80, y2: 160, filled: true, ...more } as never));
  const p = new Player(document.createElement('canvas'), d);
  p.resize(960, 540, 1);
  /** The parts painted on their own for the morph, a little into it. */
  const morph = (anims0: Anim[], anims1: Anim[], before: (p: Player) => void = noop) => {
    d.slides[0].anims = anims0;
    d.slides[1].anims = anims1;
    p.show(0);
    before(p);
    p.show(1, { transition: true });
    p.paint();
    const m = (p as unknown as { moving: { morph: { from: { part: { sel: { shapes: Set<number>; captions: Set<number> } } }[]; to: { part: { sel: { shapes: Set<number>; captions: Set<number> } } }[] } } }).moving.morph;
    const ids = (l: typeof m.from) => l.flatMap((x) => [...x.part.sel.shapes, ...x.part.sel.captions]);
    return { from: ids(m.from), to: ids(m.to) };
  };
  return { d, p, on, box, morph };
}

describe('Morph to and from slides with animations', () => {
  it('leaves out what the next slide\'s own entrance animations are still to bring in', () => {
    const s = morphShow();
    const stays = s.box(1, 100), later = s.box(1, 400);
    const got = s.morph([], [newAnim({ kind: 'shape', id: later }, 'fade')]);
    expect(got.to).toEqual([stays]);
  });

  it('leaves out the paragraphs of a text box that are still to come in', () => {
    const s = morphShow();
    const text = s.on(1, (doc) => doc.addCaption({ x: 100, y: 100, justify: 'left', runs: [{ text: 'First\nSecond', size: 20 }] } as never));
    const second = { ...newAnim({ kind: 'caption', id: text }, 'fade') };
    second.target = { ...second.target, para: 1 } as never;
    const got = s.morph([], [second]);
    expect(got.to).toEqual([text]);
    const m = (s.p as unknown as { moving: { morph: { to: { canvas: HTMLCanvasElement }[] } } }).moving.morph;
    // (its picture is cut to the first line's band: the lines are at least 20 pt apart, the text's size)
    const rects = calls.get(m.to[0].canvas)!.filter((c) => c.name === 'rect');
    expect(rects.length).toBe(1);
    expect(rects[0].args[3]).toBeLessThan(m.to[0].canvas.height - 20);
    // and with none of its paragraphs in, the text box is left out
    const none = s.morph([], [{ ...newAnim({ kind: 'caption', id: text }, 'fade'), byPara: true }]);
    expect(none.to).toEqual([]);
  });

  it('keeps what a trigger brought in on the slide before, and leaves out what one took off', () => {
    const s = morphShow();
    const button = s.box(0, 100), brought = s.box(0, 300), taken = s.box(0, 500);
    const trigger = { kind: 'shape' as const, id: button };
    const anims = [
      { ...newAnim({ kind: 'shape', id: brought }, 'appear'), trigger },
      { ...newAnim({ kind: 'shape', id: taken }, 'appear', true), trigger, start: 'with' as const },
    ];
    expect(s.morph(anims, []).from.sort()).toEqual([button, taken].sort());
    const after = s.morph(anims, [], (p) => { expect(p.fireTrigger(140, 130)).toBe(true); p.next(); });
    expect(after.from.sort()).toEqual([button, brought].sort());
  });

  it('shows no icon of a sound set to Hide During Show, on either slide', () => {
    const sound = { kind: 'picture', src: 'data:image/png;base64,AAAA', video: { src: 'data:audio/mpeg;base64,AAAA', audio: true, hide: true } };
    const page = { size: { w: 960, h: 540 } } as never;
    const make = () => {
      const doc = new Doc();
      let box = 0;
      doc.edit('Add', () => { doc.addShape({ ...sound, x1: 10, y1: 10, x2: 40, y2: 40 } as never); box = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 200 } as never).id; });
      return { doc, box };
    };
    const a = make(), b = make();
    const m = new MorphFrames(page, a.doc, slideParts(a.doc), page, b.doc, 960, 540, 1, null) as unknown as Record<'from' | 'to', { part: { sel: { shapes: Set<number> } } }[]>;
    expect(m.from.flatMap((x) => [...x.part.sel.shapes])).toEqual([a.box]);
    expect(m.to.flatMap((x) => [...x.part.sel.shapes])).toEqual([b.box]);
  });
});

describe('Color Change in the show', () => {
  const RED = '#ff0000';
  /** A shape after a Color Change to red: what its picture in the new color is painted from. */
  const changed = (s: object): Shape => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Add', () => { id = doc.addShape({ x1: 100, y1: 100, x2: 300, y2: 200, ...s } as never).id; });
    const f = new SlideFrames({ size: { w: 960, h: 540 } } as never, doc, [{ ...newAnim({ kind: 'shape', id }, 'colour'), color: RED }], 960, 540, 1, '#fff');
    painted.docs = [];
    f.draw(document.createElement('canvas').getContext('2d')!, 1);
    return shapesPainted()[0];
  };

  it('colors a drawn line', () => {
    const line = changed({ kind: 'line', color: '#0000ff', ppt: true });
    expect([line.kind, line.color]).toEqual(['line', RED]);
  });

  it('colors a shape with a picture fill', () => {
    const s = changed({ kind: 'geo', geo: 'rect', picFill: { src: 'data:image/png;base64,AA' } });
    expect([s.filled, s.fillColor, s.picFill]).toEqual([true, RED, undefined]);
  });

  it('colors a structure that is turned in 3-D too', () => {
    const doc = new Doc();
    let atom = 0;
    doc.edit('Add', () => {
      const a = doc.addAtom(100, 100), b = doc.addAtom(130, 100), c = doc.addAtom(145, 126);
      doc.addBond(a.id, b.id, 1); doc.addBond(b.id, c.id, 1);
      atom = a.id;
    });
    const target = { kind: 'atom' as const, id: atom };
    // (a quarter turn about the y axis, as a rotation matrix)
    const anims = [{ ...newAnim(target, 'colour'), color: RED }, { ...newAnim(target, 'turn3d'), view: [0, 0, 1, 0, 1, 0, -1, 0, 0] }] as Anim[];
    const f = new SlideFrames({ size: { w: 960, h: 540 } } as never, doc, anims, 960, 540, 1, '#fff');
    const screen = document.createElement('canvas');
    f.draw(screen.getContext('2d')!, 2);
    const last = calls.get(screen)!.filter((c) => c.name === 'drawImage').at(-1)!.args[0] as HTMLCanvasElement;
    // the picture drawn is the turned one, stamped in red
    expect(calls.get(last)!.filter((c) => c.name === 'fillRect').map((c) => c.fill)).toEqual([RED]);
    const layer = (f as unknown as { layers: { turned: { canvas: HTMLCanvasElement } }[] }).layers[0];
    expect(calls.get(last)!.find((c) => c.name === 'drawImage')!.args[0]).toBe(layer.turned.canvas);
  });
});
