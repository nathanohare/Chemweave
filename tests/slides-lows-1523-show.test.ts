// @vitest-environment jsdom
//
// Slide show fixes from the review of 2026-12-21 (batch 1523): Esc in a browser's full screen, a slide number typed but not
// entered, and a kiosk show in Presenter View. Values are the tests' own settings (no chemistry values).

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: () => ({ x: 0, y: 0, k: 1 }), drawDrawing: () => undefined, drawCanvasUnder: () => undefined, drawScreen: () => undefined, drawKeyTitle: () => undefined,
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));
vi.mock('../src/fonts', () => ({ registerBundledFonts: () => undefined }));
const link = vi.hoisted(() => ({ on: {} as Record<string, (m: unknown) => void>, sent: [] as Record<string, unknown>[] }));
vi.mock('../src/deck/show-link', async (orig) => ({
  ...(await orig<typeof import('../src/deck/show-link')>()),
  ShowLink: class {
    constructor(who: string, on: (m: unknown) => void) { link.on[who] = on; }
    open() { return Promise.resolve(); }
    send(m: Record<string, unknown>) { link.sent.push(m); }
    close() {}
  },
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { deckData } from '../src/deck/show-link';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';

const noop = () => undefined;
const ctx = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
window.open = (() => null) as never;

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('title-content');
  return d;
}
const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

/** A browser's full screen: the element asked for fills the screen until Esc, whose key the page doesn't get. */
function fullScreen() {
  let el: Element | null = null;
  const tell = () => document.dispatchEvent(new Event('fullscreenchange'));
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => el });
  Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: async () => { el = null; tell(); } });
  Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: async function (this: Element) { el = this; tell(); } });
  return { esc: () => { el = null; tell(); } };
}

afterEach(() => {
  for (const [o, k] of [[document, 'fullscreenElement'], [document, 'exitFullscreen'], [HTMLElement.prototype, 'requestFullscreen']] as const) delete (o as unknown as Record<string, unknown>)[k];
  document.body.replaceChildren();
});

describe('the Esc that leaves full screen in a browser', () => {
  it('is told from a link opened in another tab, which leaves full screen too', async () => {
    const screen = fullScreen();
    const p = new Presenter();
    await p.start(deckOf(2));
    const away = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    screen.esc();
    expect(p.running).toBe(true);
    away.mockRestore();
    key('Escape');
    expect(p.running).toBe(false);
  });

  it('ends the show', async () => {
    const screen = fullScreen();
    const p = new Presenter();
    const ended = vi.fn();
    p.onEnd = ended;
    await p.start(deckOf(2));
    expect(p.running).toBe(true);
    screen.esc();
    expect(p.running).toBe(false);
    expect(ended).toHaveBeenCalledTimes(1);
    // (the next show is not ended by the last one's full screen going, and a show in the window has none to leave)
    await p.start(deckOf(2));
    expect(p.running).toBe(true);
    p.stop();
    expect(ended).toHaveBeenCalledTimes(2);
    await p.start(deckOf(2), 0, { windowed: true });
    screen.esc();
    expect(p.running).toBe(true);
    p.stop();
  });

  it('puts the grid of slides away first, as the key does, and the next Esc ends the show', async () => {
    const screen = fullScreen();
    const p = new Presenter();
    await p.start(deckOf(3));
    key('g');
    expect(document.querySelector('.show-grid')).not.toBeNull();
    screen.esc();
    expect(document.querySelector('.show-grid')).toBeNull();
    expect(p.running).toBe(true);
    key('Escape');
    expect(p.running).toBe(false);
  });
});

describe('a slide number typed but not entered', () => {
  it('does not carry over to the next show', async () => {
    const p = new Presenter();
    const d = deckOf(6);
    await p.start(d, 0, { windowed: true });
    key('5');
    p.stop();
    await p.start(d, 0, { windowed: true });
    key('Enter');
    expect((p as unknown as { player: Player }).player.i).toBe(1);
    p.stop();
  });
});

describe('a kiosk show in Presenter View', () => {
  it('goes round again after the last slide, the first slide coming in with its transition for the audience', async () => {
    const pv = new PresenterView();
    const d = deckOf(2);
    await pv.start(d, 1, { kiosk: true });
    const player = (pv as unknown as { player: Player }).player;
    link.sent.length = 0;
    player.onPastEnd();
    expect(player.i).toBe(0);
    expect(link.sent).toEqual([expect.objectContaining({ kind: 'go', i: 0, transition: true })]);
    const go = link.sent[0];
    pv.stop();
    // the audience's window brings it in so
    document.body.innerHTML = '<div id="wait"></div>';
    await import('../src/audience');
    const show = vi.spyOn(Player.prototype, 'show');
    link.on.audience({ kind: 'deck', deck: deckData(d), i: 1 });
    link.on.audience(go);
    expect(show.mock.lastCall).toEqual([0, expect.objectContaining({ transition: true })]);
    (show.mock.contexts.at(-1) as Player).stop();
    show.mockRestore();
  });
});
