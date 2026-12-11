// @vitest-environment jsdom
//
// Presentation low-severity fixes (coordination batch 931), the slide show: a link covered by a
// shape in front of it, and narration and timings kept from a recording while slides are moved.
// No chemistry values: slides with plain shapes and text.

import { describe, expect, it, vi } from 'vitest';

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
vi.mock('../src/text/layout', async (orig) => ({
  ...(await orig<typeof import('../src/text/layout')>()),
  layoutText: () => ({ box: { x1: 0, y1: 0, x2: 200, y2: 30 }, lines: [] }) as never,
}));
// (any point in a text with a link is on its link: where the words fall is not what is checked)
vi.mock('../src/links', async (orig) => ({
  ...(await orig<typeof import('../src/links')>()),
  linkAtPoint: () => ({ link: 'https://example.org/' }),
}));
// reading a recording waits for the test to say it is done
const reading = vi.hoisted(() => ({ done: null as null | (() => void) }));
vi.mock('../src/deck/narration', async (orig) => ({
  ...(await orig<typeof import('../src/deck/narration')>()),
  recordingToWav: () => new Promise((resolve) => { reading.done = () => resolve({ bytes: new Uint8Array([1, 2, 3, 4]), seconds: 3 }); }),
}));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { shownDeck } from '../src/deck/shown-deck';

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('blank');
  d.go(0);
  return d;
}

describe('Slide show ▸ a link covered by a shape', () => {
  it('does not open through a filled shape in front of the shape that has it', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    doc.edit('s', () => {
      doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 300, y2: 200, filled: true, link: 'https://example.org/' } as never);
      // in front, over its left half
      doc.addShape({ kind: 'rect', x1: 50, y1: 50, x2: 200, y2: 250, filled: true } as never);
    });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(150, 150, 0)).toBeNull();
    expect(f.shapeActionAt(250, 150, 0)?.link).toBe('https://example.org/');
  });

  it('does not open a text link under a picture placed in front of the text', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    doc.edit('s', () => {
      doc.addCaption({ x: 400, y: 300, runs: [{ text: 'See this', link: 'https://example.org/' }], stack: 1 } as never);
      doc.addShape({ kind: 'picture', x1: 380, y1: 280, x2: 700, y2: 400, src: '', stack: 2 } as never);
    });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.linkAt(410, 305, 0)).toBeNull();
    // (not covered where the picture isn't)
    expect(f.linkAt(710, 305, 0)).toBe('https://example.org/');
  });

  it('covers by the outline of the shape in front, and not at all when its fill is wholly see-through', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    doc.edit('s', () => {
      doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true, link: 'https://example.org/' } as never);
      // a filled oval in front: its box's corner is over the link, its outline isn't
      doc.addShape({ kind: 'oval', x1: 100, y1: 100, x2: 300, y2: 200, filled: true } as never);
      // a clear rectangle in front of the right end
      doc.addShape({ kind: 'rect', x1: 320, y1: 100, x2: 400, y2: 200, filled: true, transparency: 1 } as never);
    });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(200, 150, 0)).toBeNull();
    expect(f.shapeActionAt(105, 105, 0)?.link).toBe('https://example.org/');
    expect(f.shapeActionAt(350, 150, 0)?.link).toBe('https://example.org/');
  });
});

describe('Record Slide Show ▸ narration kept while slides move', () => {
  it('goes on the slide it was recorded on when a slide is added before it while the recordings are read', async () => {
    const at = '../src/ui/keep-rehearsal';
    const { keepRehearsal } = await import(/* @vite-ignore */ at) as typeof import('../src/ui/keep-rehearsal');
    const d = deckOf(3);
    const shown = shownDeck(d)!;
    const third = d.slides[2];
    const flash = vi.fn();
    const kept = keepRehearsal({ times: new Map([[2, 9]]), recordings: new Map([[2, new Blob(['x'])]]), total: 9 }, shown, { isOpen: () => true, flash, changed: () => undefined });
    // a slide added at the start while the recording is read
    await vi.waitFor(() => expect(reading.done).not.toBeNull());
    d.insertSlide(0, 'blank', () => undefined);
    reading.done!();
    await kept;
    const i = d.slides.indexOf(third);
    expect(i).toBe(3);
    expect(d.slides[i].transition?.advanceAfter).toBe(9);
    expect([...d.docOf(i).shapes.values()].some((s) => s.video?.narration)).toBe(true);
    // and nowhere else
    expect(d.slides.filter((_, k) => k !== i && [...d.docOf(k).shapes.values()].some((s) => s.video?.narration))).toEqual([]);
  });

  it('says the slide recorded on is gone, not that the microphone gave no sound, when it was deleted while the recording was read', async () => {
    const at = '../src/ui/keep-rehearsal';
    const { keepRehearsal } = await import(/* @vite-ignore */ at) as typeof import('../src/ui/keep-rehearsal');
    reading.done = null;
    const d = deckOf(3);
    const shown = shownDeck(d)!;
    const flash = vi.fn();
    const kept = keepRehearsal({ times: new Map([[2, 9]]), recordings: new Map([[2, new Blob(['x'])]]), total: 9 }, shown, { isOpen: () => true, flash, changed: () => undefined });
    await vi.waitFor(() => expect(reading.done).not.toBeNull());
    d.remove([2]);
    reading.done!();
    await kept;
    const said = String(flash.mock.calls.at(-1)?.[0]);
    expect(said).not.toContain('microphone');
    expect(said).toContain('deleted');
  });
});
