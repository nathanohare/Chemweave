// @vitest-environment jsdom
//
// Slide show fixes from outside reviews (Presentation mediums, second batch):
// - an audience window opened late shows every step the presenter has shown, not every other one;
// - what a show ends with (the slide to edit, ink, timings) goes to the presentation it showed;
// - zooming while looking round a canvas slide keeps the point under the pointer in place.
// Values are the tests' own settings (no chemistry values).

import { afterEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));
vi.mock('../src/fonts', () => ({ registerBundledFonts: () => undefined }));
// the audience window's link to the presenter: its messages are handed in by the test
const link = vi.hoisted(() => ({ on: null as null | ((m: unknown) => void), sent: [] as unknown[] }));
vi.mock('../src/deck/show-link', async (orig) => ({
  ...(await orig<typeof import('../src/deck/show-link')>()),
  ShowLink: class {
    constructor(_who: string, on: (m: unknown) => void) { link.on = on; }
    open() { return Promise.resolve(); }
    send(m: unknown) { link.sent.push(m); }
    close() {}
  },
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { Presenter, bySlideNow, shownDeck } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import { ShowActions } from '../src/ui/show-actions';
import { deckData } from '../src/deck/show-link';

const noop = () => undefined;
const ctx = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;

/** A deck whose second slide is a canvas with four keyframes (three moves, one on each click). */
function canvasDeck(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addCanvasSlide();
  const c = d.slides[1].canvas!;
  d.setCanvas({ ...c, keys: [...c.keys, { id: 2, x: 2000, y: 0, zoom: 1 }, { id: 3, x: 4000, y: 0, zoom: 1 }, { id: 4, x: 6000, y: 0, zoom: 1 }] }, 'Add keyframes', 1);
  const doc = d.docOf(1);
  doc.edit('a', () => { doc.addAtom(100, 100); doc.addAtom(6600, 300); });
  return d;
}

afterEach(() => vi.useRealTimers());

describe('an audience window opened during the show', () => {
  it('shows every step the presenter has shown', async () => {
    document.body.innerHTML = '<div id="wait"></div>';
    await import('../src/audience');
    const show = vi.spyOn(Player.prototype, 'show');
    link.on!({ kind: 'deck', deck: deckData(canvasDeck()), i: 1, done: 3 });
    const player = show.mock.contexts.at(-1) as Player;
    expect(player.i).toBe(1);
    expect(player.done).toBe(3);
    show.mockRestore();
    player.stop();
    document.body.replaceChildren();
  });
});

describe('an audience window opened while a step plays', () => {
  it('is told of that step as reached', () => {
    const p = new Player(document.createElement('canvas'), canvasDeck());
    p.resize(1600, 900, 1);
    p.show(1);
    p.next();
    expect(p.busy).toBe(true);
    expect(p.done).toBe(0);
    expect(p.reached).toBe(1);
    p.stop();
  });
});

describe('the end of a show', () => {
  it('names the presentation it showed, whichever is active by then', async () => {
    const d = canvasDeck();
    const show = new Presenter();
    const ended = vi.fn();
    show.onEnd = ended;
    await show.start(d, 0, { windowed: true });
    show.stop();
    expect(ended).toHaveBeenCalledWith(0, expect.objectContaining({ deck: d }));
  });

  it('keeps what it keeps on the slides it was drawn on, though slides were added or moved meanwhile', () => {
    const d = canvasDeck();
    d.addSlide('title-content');
    const shown = shownDeck(d)!;
    const [a, b] = d.slides;
    // while it asked: a slide added at the start, and the last one deleted
    d.slides.splice(0, d.slides.length, { ...a }, a, b);
    const now = bySlideNow(shown, new Map([[0, 'first'], [1, 'second'], [2, 'third']]));
    expect([...now]).toEqual([[1, 'first'], [2, 'second']]);
  });
});

describe('zooming while looking round a canvas slide', () => {
  it('keeps the point under the pointer, and the middle of the view, in place', () => {
    vi.useFakeTimers();
    const d = canvasDeck();
    const p = new Player(document.createElement('canvas'), d);
    p.resize(1600, 900, 1);
    p.show(1);
    // looked round to the right, off the canvas's start
    p.panBy(-600, -200);
    const at = p.slidePlace, v = p.freeView!;
    const under = (sx: number, sy: number, a = p.slidePlace) => ({ x: (sx - a.x) / a.k, y: (sy - a.y) / a.k });
    const before = under(400, 300, at);
    p.zoomAt(2, 400, 300);
    const after = under(400, 300);
    expect(after.x).toBeCloseTo(before.x, 3);
    expect(after.y).toBeCloseTo(before.y, 3);
    // (+ and - zoom round the middle of what is in view)
    const mid = { x: (p.freeView!.x1 + p.freeView!.x2) / 2, y: (p.freeView!.y1 + p.freeView!.y2) / 2 };
    p.zoomAt(1.25);
    expect((p.freeView!.x1 + p.freeView!.x2) / 2).toBeCloseTo(mid.x, 3);
    expect((p.freeView!.y1 + p.freeView!.y2) / 2).toBeCloseTo(mid.y, 3);
    expect(v.x1).not.toBe(0);
    // at the nearest zoom, turning further leaves the view where it is
    for (let i = 0; i < 30; i++) p.zoomAt(2, 1500, 800);
    const near = p.freeView!;
    p.zoomAt(2, 1500, 800);
    expect(p.freeView).toEqual(near);
    // and a wild wheel turn does nothing
    expect(p.zoomAt(Infinity)).toBe(false);
    expect(p.zoomAt(0)).toBe(false);
    expect(p.freeView).toEqual(near);
    p.stop();
  });
});

describe('a custom show that plays a slide more than once', () => {
  const two = () => { const d = Deck.blank(new Doc()); d.attach(); d.setLayout('blank'); d.addSlide('blank'); return d; };

  it('goes on in the audience\'s window from the place the presenter\'s show has reached', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const d = two();
    const pv = new PresenterView();
    const p = new Player(document.createElement('canvas'), d);
    try {
      await pv.start(d, 0, { order: [0, 1, 0, 1] });
      const mine = (pv as unknown as { player: Player }).player;
      mine.show(1, { pos: 3 });
      link.sent.length = 0;
      mine.onAuto(1, 0);
      const go = link.sent.find((m) => (m as { kind: string }).kind === 'go') as { i: number; done: number; transition: boolean; pos: number };
      p.order = [0, 1, 0, 1];
      p.show(1, { pos: 1 });
      p.follow(go.i, go.done, false, go.pos);
      expect(p.position).toBe(3);
      // the last place: nothing after it
      expect(p.after(1)).toBe(-1);
    } finally { pv.stop(); p.stop(); open.mockRestore(); vi.unstubAllGlobals(); }
  });

  it('goes to its last place by a Last Slide link', () => {
    const d = two();
    const p = new Player(document.createElement('canvas'), d);
    p.order = [0, 1, 0];
    p.show(0);
    const actions = new ShowActions(d, p, document.createElement('canvas'), {
      go: (i: number, pos?: number) => p.show(i, { pos }), next: noop, prev: noop, end: noop, open: noop,
    });
    actions.follow('#last');
    expect(p.position).toBe(2);
    p.stop();
  });
});

describe('Presenter View: the audience\'s window opening', () => {
  it('finishes the opening transition here, so one click then goes on in both windows', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const d = Deck.blank(new Doc());
    d.attach(); d.setLayout('blank'); d.addSlide('blank');
    d.slides[0].transition = { kind: 'fade', dur: 1 };
    const pv = new PresenterView();
    try {
      await pv.start(d, 0, {});
      const p = (pv as unknown as { player: Player }).player;
      expect(p.busy).toBe(true);
      link.on!({ kind: 'hello' });
      expect(p.busy).toBe(false);
      p.next();
      expect(p.i).toBe(1);
    } finally { pv.stop(); open.mockRestore(); vi.unstubAllGlobals(); }
  });
});
