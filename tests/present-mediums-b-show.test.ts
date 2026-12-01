// @vitest-environment jsdom
//
// A black or white screen in the slide show: pictures and fonts arriving late clear the show's
// caches without painting the slide over the screen, and the show's videos hide under it.
// Values are the test's own settings (no chemistry values).

import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/deck/slide-view', () => ({ paintSlide: () => ({ x: 0, y: 0, k: 1 }), drawDrawing: () => undefined }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false }));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { Presenter } from '../src/ui/present';

const noop = () => undefined;
const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx2d;

function deck(layout = 'title-content'): { host: Doc; d: Deck } {
  const host = new Doc();
  const d = Deck.blank(host);
  d.attach();
  d.setLayout(layout as never);
  return { host, d };
}

describe('a black or white screen in the show', () => {
  it('is not painted over when pictures or fonts arrive, and videos hide under it', () => {
    const { d } = deck('blank');
    const canvas = document.createElement('canvas');
    const host = document.createElement('div');
    host.append(canvas);
    document.body.append(host);
    HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = noop;
    const doc = d.docOf(0);
    doc.edit('video', () => doc.addShape({ kind: 'picture', x1: 10, y1: 10, x2: 200, y2: 120, src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 }, video: { src: 'data:video/mp4;base64,AAAA' } } as never));
    (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    p.show(0);
    const paint = vi.spyOn(p, 'paint');
    p.forget();
    expect(paint).not.toHaveBeenCalled();
    p.hideMedia(true);
    expect(host.querySelector('video')!.style.visibility).toBe('hidden');
    p.hideMedia(false);
    expect(host.querySelector('video')!.style.visibility).toBe('');
    p.stop();
    host.remove();
  });

  it('is what the player paints, whatever paints it, until it is taken off', () => {
    const { d } = deck('blank');
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
    const p = new Player(canvas, d);
    p.resize(960, 540, 1);
    p.show(0);
    const cover = vi.fn();
    p.cover = cover;
    p.paint();
    expect(cover).toHaveBeenCalledTimes(1);
    p.cover = null;
    p.paint();
    expect(cover).toHaveBeenCalledTimes(1);
    p.stop();
    canvas.remove();
  });

  it('comes off in the show when Home goes to the first slide', async () => {
    const { d } = deck('blank');
    d.addSlide('blank');
    (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1;
    const show = new Presenter();
    await show.start(d, 1, { windowed: true });
    const root = document.querySelector('.present')!;
    const key = (k: string) => root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const player = (show as unknown as { player: Player }).player;
    key('b');
    expect(player.cover).not.toBeNull();
    key('Home');
    expect(player.i).toBe(0);
    expect(player.cover).toBeNull();
    show.stop();
  });
});
