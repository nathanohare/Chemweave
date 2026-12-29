// @vitest-environment jsdom
//
// A slide show's see-through video and the picture under it (coordinators #2635). Slide geometry and drawing calls only, no chemistry values.
import { afterEach, beforeEach, expect, describe, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number) => { c.width = w; c.height = h; return { x: 0, y: 0, k: 1 }; },
  drawDrawing: () => undefined,
}));

import { newAnim } from '../src/deck/animation';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { Doc } from '../src/model';

type Call = { name: string; args: unknown[]; alpha: number };
const calls = new Map<HTMLCanvasElement, Call[]>();
let host: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  calls.clear();
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = function (this: HTMLCanvasElement) {
    const list = calls.get(this) ?? [];
    calls.set(this, list);
    // (its see-through is put back by restore(), as a canvas's is)
    const held: number[] = [], state: Record<string, unknown> = { canvas: this, globalAlpha: 1 };
    return new Proxy(state, {
      get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: 6 * s.length }) : (...a: unknown[]) => {
        if (k === 'save') held.push(t.globalAlpha as number); else if (k === 'restore') t.globalAlpha = held.pop() ?? 1;
        list.push({ name: String(k), args: a, alpha: t.globalAlpha as number });
      }),
      set: (t, k, v) => { t[k as string] = v; return true; },
    });
  };
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => undefined;
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => { host.remove(); vi.useRealTimers(); });

/** A show at a pixel a point of one slide with a video made see-through by an animation that has played. */
function show(transparency: number) {
  const d = Deck.blank(new Doc());
  d.attach();
  const doc = d.docOf(0);
  const id = doc.edit('v', () => doc.addShape({ kind: 'picture', src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' }, x1: 100, y1: 100, x2: 300, y2: 200 } as never)).id;
  d.slides[0].anims = [{ ...newAnim({ kind: 'shape', id }, 'transparency'), opacity: transparency, start: 'after', dur: 0.01 } as never];
  const canvas = document.createElement('canvas');
  host.append(canvas);
  const p = new Player(canvas, d);
  p.resize(960, 540, 1);
  p.show(0);
  // (its animation played to the end)
  vi.advanceTimersByTime(2000);
  return { p, canvas, video: () => host.querySelector('video')! };
}
/** What the last paint of the slide did to the canvas. */
const lastPaint = (c: HTMLCanvasElement) => { const l = calls.get(c)!; return l.slice(l.map((x) => x.name).lastIndexOf('setTransform')); };

describe('a slide show\'s video made see-through by an animation', () => {
  it('has its picture on the slide cut out from under it once it shows a frame of its own', () => {
    const { p, canvas, video } = show(0.5);
    p.paint();
    expect(video().style.opacity).toBe('0.5');
    // (nothing of its own to show yet: the picture stands there)
    expect(lastPaint(canvas).some((c) => c.name === 'clip' && c.args[0] === 'evenodd')).toBe(false);
    video().dispatchEvent(new Event('loadeddata'));
    const now = lastPaint(canvas), at = now.findIndex((c) => c.name === 'clip' && c.args[0] === 'evenodd');
    expect(at).toBeGreaterThan(-1);
    // (cut to the video's place, and the rest of its layer drawn as before)
    const corners = now.slice(0, at).filter((c) => c.name === 'moveTo' || c.name === 'lineTo').slice(-4).map((c) => c.args);
    expect(corners).toEqual([[100, 100], [300, 100], [300, 200], [100, 200]]);
    expect(now.slice(at).some((c) => c.name === 'drawImage')).toBe(true);
  });
  it('has its picture back in what a transition to the next slide goes from', () => {
    const { p, canvas, video } = show(0.5);
    p.paint();
    video().dispatchEvent(new Event('loadeddata'));
    expect(lastPaint(canvas).some((c) => c.args[0] === 'evenodd')).toBe(true);
    p.deck.slides.push(Deck.blank(new Doc()).slides[0]);
    p.deck.slides[1].transition = { kind: 'fade', dur: 1 } as never;
    const had = new Set(calls.keys());
    p.show(1, { transition: true });
    // (drawn again without the video's place cut out, not copied from the screen)
    const from = [...calls].filter(([c]) => !had.has(c)).map(([, l]) => l).find((l) => l.some((c) => c.name === 'setTransform'))!;
    expect(from.some((c) => c.name === 'drawImage')).toBe(true);
    expect(from.some((c) => c.name === 'drawImage' && c.args[0] === canvas) || from.some((c) => c.args[0] === 'evenodd')).toBe(false);
  });
});
