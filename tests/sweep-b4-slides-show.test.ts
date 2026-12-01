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

describe('Presenter View and the audience window', () => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
  const twoSlides = (): Deck => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    return d;
  };
  /** Start a show; the audience window is a second link on the show's channel (its name is in the address opened). */
  async function started(opts: { noNarration?: boolean } = {}, deck = twoSlides()) {
    const { PresenterView } = await import('../src/ui/presenter-view');
    const { ShowLink } = await import('../src/deck/show-link');
    const opened: string[] = [];
    window.open = ((u: string) => { opened.push(u); return null; }) as never;
    const pv = new PresenterView();
    await pv.start(deck, 0, opts);
    const show = new URL(opened[0], 'http://x/').searchParams.get('show') ?? '';
    const heard: { kind: string; deck?: { play?: Record<string, unknown> } }[] = [];
    const audience = new ShowLink('audience', (m) => heard.push(m as never), show);
    await audience.open();
    return { pv, audience, heard, show, ShowLink };
  }
  const settle = () => new Promise((r) => setTimeout(r, 30));
  it('sends "show without narration" to the audience window', async () => {
    const { pv, audience, heard } = await started({ noNarration: true });
    audience.send({ kind: 'hello' });
    await settle();
    expect(heard.find((m) => m.kind === 'deck')!.deck!.play!.noNarration).toBe(true);
    audience.close();
    pv.stop();
  });
  it('two shows in two tabs do not hear each other', async () => {
    const a = await started();
    const heardByB: string[] = [];
    // another show's audience window (its own name) must not be answered by the first show
    const other = new a.ShowLink('audience', (m) => heardByB.push(m.kind), 'another-show');
    await other.open();
    other.send({ kind: 'hello' });
    await settle();
    expect(heardByB).toEqual([]);
    expect(a.show).not.toBe('');
    other.close();
    a.audience.close();
    a.pv.stop();
  });
  it('an automatic advance in the presenter\'s window is sent on as the place the show has got to', async () => {
    const d = twoSlides();
    d.slides[0].transition = { kind: 'none', duration: 0, advanceAfter: 0.05 } as never;
    const { pv, audience, heard } = await started({}, d);
    await new Promise((r) => setTimeout(r, 200));
    const goes = heard.filter((m) => m.kind === 'go') as unknown as { i: number; done: number }[];
    expect(goes.length).toBe(1);
    expect(goes[0].i).toBe(1);
    expect(goes[0].done).toBe(0);
    expect(heard.filter((m) => m.kind === 'next').length).toBe(0);
    audience.close();
    pv.stop();
  });
  it('a Black Screen holds the automatic advance until it is taken off', async () => {
    const d = twoSlides();
    d.slides[0].transition = { kind: 'none', duration: 0, advanceAfter: 0.3 } as never;
    const { pv, audience, heard } = await started({}, d);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    await new Promise((r) => setTimeout(r, 500));
    expect(heard.filter((m) => m.kind === 'go').length).toBe(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    await new Promise((r) => setTimeout(r, 100));
    expect(heard.filter((m) => m.kind === 'go').length).toBe(1);
    audience.close();
    pv.stop();
  });
});

describe('The audience window follows to the place the show has got to', () => {
  const stepped = (): Deck => {
    const host = new Doc();
    const d = Deck.blank(host);
    d.attach();
    d.setLayout('blank');
    const add = (x1: number) => (host.edit('s', () => host.addShape({ kind: 'rect', x1, y1: 60, x2: x1 + 70, y2: 140 } as never)) as { id: number }).id;
    d.slides[0].anims = [newAnim({ kind: 'shape', id: add(40) }, 'fade'), newAnim({ kind: 'shape', id: add(400) }, 'fade')];
    return d;
  };
  const player = (d: Deck) => {
    (globalThis as any).requestAnimationFrame = () => 1;
    (globalThis as any).cancelAnimationFrame = noop;
    const p = new Player(document.createElement('canvas'), d);
    p.resize(1920, 1080, 1);
    p.show(0);
    return p;
  };
  it('plays the next step when it is at the one before', () => {
    const p = player(stepped());
    p.follow(0, 1);
    p.next(); // (the click that ends the step's motion)
    expect(p.done).toBe(1);
  });
  it('catches up when it is still playing the step before the one the presenter is at', () => {
    const p = player(stepped());
    p.next(); // playing step 1
    p.follow(0, 2);
    p.next();
    expect(p.done).toBe(2);
  });
  it('goes to a slide that is two on, at its step', () => {
    const d = stepped();
    d.addSlide('title-content');
    d.addSlide('title-content');
    const p = player(d);
    p.follow(2, 0);
    expect(p.i).toBe(2);
  });
});
