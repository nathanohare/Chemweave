// @vitest-environment jsdom
//
// Slide show and animation lows: see-through shapes over a button, videos with animations of their
// own, Key Views, the tags of animations and Outline View. Only slide geometry (points on a
// 960 × 540 slide, shown at a pixel a point) is checked, no chemistry values.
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
import { newAnim, type Anim } from '../src/deck/animation';
import { parseOutline } from '../src/deck/outline';
import { AnimationUI } from '../src/ui/animation-ui';
import { askKeyViews } from '../src/ui/key-views';

const noop = () => undefined;
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: 6 * s.length }) : k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
  set: (t, k, v) => { t[k as string] = v; return true; },
});
const dialog = HTMLDialogElement.prototype as unknown as { showModal?: () => void; close?: () => void };
dialog.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
dialog.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

const LINK = 'https://example.org/';
const noSel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

function slide(): { d: Deck; doc: Doc; add: (s: object) => number } {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  const add = (s: object) => { let id = 0; doc.edit('Add', () => { id = doc.addShape(s as never).id; }); return id; };
  return { d, doc, add };
}

describe('Slide show ▸ a shape made see-through over a button', () => {
  it('lets a click through once its Transparency animation has made it wholly clear', () => {
    for (const [clear, link] of [[1, LINK], [0.5, undefined]] as const) {
      const { d, doc, add } = slide();
      add({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true, link: LINK });
      const top = add({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true });
      const a: Anim = { ...newAnim({ kind: 'shape', id: top }, 'transparency'), opacity: clear };
      const f = new SlideFrames(d.page(0), doc, [a], 960, 540, 1, '#fff');
      expect(f.shapeActionAt(250, 150, 0)).toBeNull();
      expect(f.shapeActionAt(250, 150, 1)?.link).toBe(link);
    }
  });
});

describe('Slide show ▸ a playing video with an animation of its own', () => {
  let host: HTMLDivElement;
  beforeEach(() => {
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.append(host);
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    HTMLMediaElement.prototype.pause = noop;
  });
  afterEach(() => { host.remove(); vi.useRealTimers(); });

  /** The show of a slide with a video at 100..300 × 100..200 and one animation of it, started: the video's element, half way (0.5 s) into the 1 s step. */
  function halfway(anim: Partial<Anim> & { effect: Anim['effect'] }) {
    const { d, add } = slide();
    const id = add({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 200, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } });
    d.slides[0].anims = [{ ...newAnim({ kind: 'shape', id }, anim.effect), ...anim, dur: 1 }];
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    p.show(0);
    const v = host.querySelector('video')!;
    p.next();
    vi.advanceTimersByTime(500);
    return { p, v };
  }

  /** The corners (pixels from its own top left corner) an element is cut to. */
  const cornersOf = (el: HTMLElement) => /^polygon\((.*)\)$/.exec(el.style.clipPath)![1].split(', ').map((q) => q.split(' ').map(parseFloat));

  it('turns see-through with it and stays so', () => {
    const { p: half, v } = halfway({ effect: 'transparency', opacity: 0.6 });
    // (from solid to 60% see-through)
    expect(Number(v.style.opacity)).toBeLessThan(0.95);
    expect(Number(v.style.opacity)).toBeGreaterThan(0.45);
    vi.advanceTimersByTime(1000);
    expect(Number(v.style.opacity)).toBeCloseTo(0.4, 5);
    expect(half.mediaAt(250, 150)).toBe(true);
    host.replaceChildren();
    // (wholly clear, it takes no click)
    const { p } = halfway({ effect: 'transparency', opacity: 1 });
    vi.advanceTimersByTime(1000);
    expect(p.mediaAt(250, 150)).toBe(false);
  });

  it('fades, is wiped and flies out with it', () => {
    const faded = halfway({ effect: 'fade', exit: true }).v;
    expect(Number(faded.style.opacity)).toBeGreaterThan(0.2);
    expect(Number(faded.style.opacity)).toBeLessThan(0.8);
    host.replaceChildren();
    // wiped away from the left edge: what is left is at the left, the full height
    const wiped = halfway({ effect: 'wipe', exit: true, from: 'left' }).v;
    const corners = cornersOf(wiped);
    expect(Math.max(...corners.map(([x]) => x))).toBeLessThan(160);
    expect(Math.min(...corners.map(([x]) => x))).toBeLessThanOrEqual(0);
    expect(Math.max(...corners.map(([, y]) => y))).toBeGreaterThanOrEqual(100);
    host.replaceChildren();
    const flown = halfway({ effect: 'fly', exit: true, from: 'right' }).v;
    expect(parseFloat(flown.style.left)).toBeGreaterThan(300);
  });

  it('a wipe on a canvas slide keeps the video cut at the edge of the slide', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addCanvasSlide();
    const doc = d.docOf(1);
    let id = 0;
    doc.edit('Add', () => { id = doc.addShape({ kind: 'picture', x1: -50, y1: 100, x2: 50, y2: 200, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } } as never).id; });
    d.slides[1].anims = [{ ...newAnim({ kind: 'shape', id }, 'wipe'), exit: true, from: 'right', dur: 1 }];
    const canvas = document.createElement('canvas');
    host.append(canvas);
    const p = new Player(canvas, d);
    // (a bar 100 pixels wide on each side: the video's left half is over it)
    p.resize(1160, 540, 1);
    p.show(1);
    const v = host.querySelector('video')!;
    expect(Math.min(...cornersOf(v).map(([x]) => x))).toBe(50);
    p.next();
    vi.advanceTimersByTime(250);
    const xs = cornersOf(v).map(([x]) => x);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(50);
  });
});

describe('Key Views', () => {
  it('keeps the time of a turn shorter than 0.2 s when the window is saved as it was', async () => {
    const base = new Doc();
    base.edit('a', () => { base.addAtom(0, 0); base.addAtom(10, 0); });
    const save = async (type?: string) => {
      const got = askKeyViews({ base, views: [[1, 0, 0, 0, 1, 0, 0, 0, 1]], dur: 0.1 });
      const d = document.querySelector<HTMLDialogElement>('dialog.key-views')!;
      if (type !== undefined) d.querySelector<HTMLInputElement>('input[name=dur]')!.value = type;
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      return (await got)!.dur;
    };
    expect(await save()).toBe(0.1);
    expect(await save('0')).toBe(0.2);
    expect(await save('3')).toBe(3);
  });
});

describe('the tags of a slide\'s animations', () => {
  it('a text box and its first paragraph share one tag', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left' }));
    const anims: Anim[] = [newAnim({ kind: 'caption', id: c.id }, 'fade'), { ...newAnim({ kind: 'caption', id: c.id, para: 0 }, 'colour') }, { ...newAnim({ kind: 'caption', id: c.id, para: 1 }, 'colour') }];
    const texts: { text: string; y: number }[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'fillText' ? (text: string, _x: number, y: number) => texts.push({ text, y }) : noop), set: () => true });
    const fake = { showsMarkers: true, anims: () => anims, current: () => [], hooks: { doc: () => doc, deck: () => null, selection: noSel } };
    (AnimationUI.prototype as unknown as { drawMarkers(c: unknown, s: number): void }).drawMarkers.call(fake, ctx, 1);
    expect(texts.map((t) => t.text)).toEqual(['1, 2', '3']);
    expect(texts[1].y).toBeGreaterThan(texts[0].y + 8);
    // (0, what plays by itself as the slide comes in, stays first)
    anims.splice(0, 3, { ...newAnim({ kind: 'caption', id: c.id }, 'fade'), start: 'after' }, newAnim({ kind: 'caption', id: c.id }, 'colour'));
    texts.length = 0;
    (AnimationUI.prototype as unknown as { drawMarkers(c: unknown, s: number): void }).drawMarkers.call(fake, ctx, 1);
    expect(texts.map((t) => t.text)).toEqual(['0, 1']);
  });
});

describe('Outline View', () => {
  it('a new line typed like one that starts with spaces is a line of its own, at the level typed', () => {
    const had = [{ text: 'First', level: 0 }, { text: '    code', level: 0 }];
    // (four spaces typed are a level; the line there already keeps its spaces as text)
    expect(parseOutline('First\nNew\n    code\n    code', had)).toEqual([{ text: 'First', level: 0 }, { text: 'New', level: 0 }, { text: '    code', level: 0 }, { text: 'code', level: 1 }]);
    expect(parseOutline('First\n    code', had)).toEqual(had);
    // put in above that line: the end of the text, which was left alone, says which one is new
    expect(parseOutline('First\n    code\n    code', had, '\n    code'.length)).toEqual([{ text: 'First', level: 0 }, { text: 'code', level: 1 }, { text: '    code', level: 0 }]);
  });
});
