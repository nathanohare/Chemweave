// @vitest-environment jsdom
// Regression tests for slide show playback findings (bugs 7 and 8).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clips = vi.hoisted(() => [] as { x: number; y: number; w: number; h: number }[]);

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
import { defaultMaster, WIDE } from '../src/deck/deck';
import { MorphFrames, SlideFrames } from '../src/deck/playback';
import { newAnim, slideParts } from '../src/deck/animation';
import type { SlidePage } from '../src/deck/slide-view';

const mockCtx = new Proxy({}, {
  get(_t, k: string) {
    if (k === 'measureText') return (t: string) => ({ width: t.length * 60 });
    if (k === 'rect') return (x: number, y: number, w: number, h: number) => { clips.push({ x, y, w, h }); };
    return () => undefined;
  },
  set: () => true,
});

const page = (): SlidePage => ({ size: WIDE, master: defaultMaster(), layout: 'blank', index: 0 });

beforeEach(() => {
  clips.length = 0;
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => mockCtx;
});
afterEach(() => { vi.restoreAllMocks(); });

describe('Slide show hit testing and clipping fixes', () => {
  it('ignores hidden caption hyperlinks and hidden caption triggers in a show', () => {
    const build = (hidden: boolean) => {
      const doc = new Doc();
      let capId = 0, boxId = 0;
      doc.bulk(() => {
        capId = doc.addCaption({
          x: 100, y: 100,
          runs: [{ text: 'Open link', link: 'https://example.org/', size: 18 }],
          justify: 'left',
          ...(hidden ? { hidden: true } : {}),
        }).id;
        boxId = doc.addShape({ kind: 'rect', x1: 300, y1: 100, x2: 380, y2: 160, color: '#000000' }).id;
      });
      const anims = [{ ...newAnim({ kind: 'shape', id: boxId }, 'fade'), trigger: { kind: 'caption' as const, id: capId } }];
      return { capId, frames: new SlideFrames(page(), doc, anims, 960, 540, 1, null) };
    };
    const visible = build(false);
    expect(visible.frames.linkAt(120, 96)).toBe('https://example.org/');
    expect(visible.frames.triggerAt(140, 96, new Map())).toBe(`caption ${visible.capId}`);

    const hidden = build(true);
    expect(hidden.frames.linkAt(120, 96)).toBeNull();
    expect(hidden.frames.triggerAt(140, 96, new Map())).toBeNull();
  });

  it('sizes by-paragraph animation layers to the real text width instead of a 16 pt clip', () => {
    const doc = new Doc();
    let capId = 0;
    doc.bulk(() => {
      capId = doc.addCaption({
        x: 100, y: 100,
        runs: [{ text: 'First paragraph text\nSecond paragraph text', size: 18 }],
        justify: 'left',
      }).id;
    });
    const anims = [{ ...newAnim({ kind: 'caption', id: capId }, 'fade'), byPara: true }];
    new SlideFrames(page(), doc, anims, 960, 540, 1, null);
    expect(clips.length).toBe(2);
    for (const r of clips) expect(r.w).toBeGreaterThan(100);
  });

  it('sizes Morph caption pieces with real text bounds instead of a 16 pt clip', () => {
    const d0 = new Doc(), d1 = new Doc();
    d0.bulk(() => {
      d0.addCaption({
        x: 100, y: 100,
        runs: [{ text: 'Heading moving across the slide', size: 20 }],
        justify: 'left',
      });
    });
    d1.bulk(() => {
      d1.addCaption({
        x: 300, y: 100,
        runs: [{ text: 'Heading moving across the slide', size: 20 }],
        justify: 'left',
      });
    });
    new MorphFrames(page(), d0, slideParts(d0), page(), d1, 960, 540, 1, null);
    expect(clips.length).toBe(2);
    for (const r of clips) {
      expect(r.w).toBeGreaterThan(100);
      expect(r.h).toBeGreaterThan(20);
    }
  });
});
