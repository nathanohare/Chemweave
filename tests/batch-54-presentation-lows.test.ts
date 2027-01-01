// @vitest-environment jsdom
//
// [C] batch 54: Presentation and Design lows (coordinators #1225). Each test fails before its fix.
import { describe, expect, it, vi } from 'vitest';

const paints = vi.hoisted(() => ({ slides: 0, ready: [] as (() => void)[], views: [] as number[][] }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size?: { w: number; h: number } }) => {
    paints.slides++;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const size = p.size ?? { w, h };
    const k = Math.min(w / size.w, h / size.h);
    return { x: (w - size.w * k) / 2, y: (h - size.h * k) / 2, k };
  },
  drawDrawing: () => undefined,
  drawCanvasUnder: () => undefined,
  drawScreen: () => undefined,
  drawKeyTitle: () => undefined,
}));
// (a picture finishing loading is what the window waits for: the test says when one has)
vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()),
  onImageReady: (fn: () => void) => { paints.ready.push(fn); return () => { paints.ready = paints.ready.filter((f) => f !== fn); }; },
}));

// (the views the preview is drawn at are what Play is seen by)
vi.mock('../src/deck/turn-render', () => ({
  Turner: class { reach = 10; centre = { x: 0, y: 0 }; constructor(private d: unknown) {} at(v: number[]) { paints.views.push(v); return this.d; } },
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { fitPasted } from '../src/io/fit-drawing';
import { pickReuseSlides } from '../src/ui/reuse-slides';
import { askKeyViews } from '../src/ui/key-views';
import { editCustomShows } from '../src/ui/show-setup-dialog';
import { axisView } from '../src/deck/turn3d';

const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

describe('Slide show ▸ a turned shape with a link', () => {
  it('takes a click where the turned shape is, and not where its unturned box was', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.go(0);
    const doc = d.docOf(0);
    // a wide, thin bar from 100 to 400 across and 280 to 320 down, turned a quarter turn about its middle (250, 300):
    // it now stands from 230 to 270 across and 150 to 450 down
    doc.edit('s', () => { doc.addShape({ kind: 'rect', x1: 100, y1: 280, x2: 400, y2: 320, filled: true, rot: 90, link: 'https://example.org/' } as never); });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    const { x, y, k } = f.place;
    const at = (px: number, py: number) => f.shapeActionAt(x + px * k, y + py * k, 0)?.link ?? null;
    expect(at(250, 420)).toBe('https://example.org/');
    // (and its box, which a zoom grows from, is where it shows)
    const r = f.shapeActionAt(x + 250 * k, y + 420 * k, 0)!.rect;
    expect((r.x2 - r.x1) / k).toBeCloseTo(40);
    expect((r.y2 - r.y1) / k).toBeCloseTo(300);
    expect(at(120, 300)).toBeNull();
  });
});

describe('Pasting a drawing ▸ a table\'s note', () => {
  it('keeps a note\'s own size when it is the table\'s size', () => {
    const src = new Doc();
    let id = 0;
    src.edit('draw', () => {
      const a = src.addAtom(0, 0);
      const b = src.addAtom(10, 0);
      src.addBond(a.id, b.id, 1);
      id = src.addShape({
        kind: 'table', x1: 0, y1: 20, x2: 100, y2: 40,
        table: { cols: [100], rows: [[{ runs: [{ text: 'A' }] }]], head: 0, lines: 'grid', size: 10, notes: [{ text: 'a Note.', size: 10 }] },
      } as never).id;
    });
    // (bonds twice as long: the table's size and the note's both double)
    fitPasted(src, src.style, 20);
    const t = src.shapes.get(id)!.table!;
    expect(t.size).toBeCloseTo(20);
    expect(t.notes![0].size).toBeCloseTo(20);
  });
});

describe('Reuse Slides', () => {
  it('paints its slides again once a picture on them has loaded', () => {
    vi.useFakeTimers();
    try {
      document.body.replaceChildren();
      paints.slides = 0;
      const from = { slides: [{}, {}], size: { w: 960, h: 540 }, master: {}, page: () => ({ size: { w: 960, h: 540 } }), docOf: () => new Doc() } as unknown as Deck;
      void pickReuseSlides('pictures.pptx', from, false);
      vi.runAllTimers();
      expect(paints.slides).toBe(2);
      for (const f of paints.ready) f();
      vi.runAllTimers();
      expect(paints.slides).toBe(4);
      document.querySelector('dialog')!.dispatchEvent(new Event('close'));
      expect(paints.ready).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('3-D Rotation: Key Views ▸ Play', () => {
  it('goes on through every key view, not only the first', async () => {
    vi.useFakeTimers();
    try {
      document.body.replaceChildren();
      const first = axisView('y', 60), last = axisView('y', 120);
      void askKeyViews({ base: new Doc(), views: [first, last], dur: 0.2 });
      paints.views = [];
      document.querySelector<HTMLButtonElement>('[data-act=play]')!.click();
      await vi.advanceTimersByTimeAsync(5000);
      const end = paints.views[paints.views.length - 1];
      end.forEach((x, i) => expect(x).toBeCloseTo(last[i], 6));
      document.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    } finally {
      vi.useRealTimers();
    }
  });
  it('plays the views there were when it was pressed, though one is added while it plays', async () => {
    vi.useFakeTimers();
    try {
      document.body.replaceChildren();
      const first = axisView('y', 60);
      void askKeyViews({ base: new Doc(), views: [first], dur: 0.2 });
      paints.views = [];
      document.querySelector<HTMLButtonElement>('[data-act=play]')!.click();
      // Add Key View while it plays (the view showing then is the drawing's own)
      document.querySelector<HTMLButtonElement>('[data-act=add]')!.click();
      await vi.advanceTimersByTimeAsync(5000);
      const end = paints.views[paints.views.length - 1];
      end.forEach((x, i) => expect(x).toBeCloseTo(first[i], 6));
      document.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    } finally {
      vi.useRealTimers();
    }
  });
});

it('does not reuse a removed custom show id when making a copy', async () => {
  const pending = editCustomShows([{ id: 0, name: 'A', slides: [1] }, { id: 1, name: 'B', slides: [1] }], [{ id: 1, name: 'Example' }]);
  const dialog = document.querySelector<HTMLDialogElement>('dialog.show-setup')!;
  const list = dialog.querySelector<HTMLSelectElement>('.cs-list')!;
  const button = (name: string) => [...dialog.querySelectorAll('button')].find((b) => b.textContent === name)!;
  list.value = '1';
  button('Remove').click();
  button('Copy').click();
  dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  expect((await pending)?.shows.map((s) => s.id)).toEqual([0, 2]);
});
