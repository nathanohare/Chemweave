// @vitest-environment jsdom
//
// Batch 837, File ▸ New Design's gallery: a template's picture, kept so going back to a category is
// instant, is drawn again for a screen of another pixel size (a window moved to another screen),
// instead of the one drawn for the first screen being stretched.

import { describe, expect, it, vi } from 'vitest';

const painted = vi.hoisted(() => ({ n: 0, dpr: [] as number[], during: () => {} }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (_c: unknown, _w: number, _h: number, dpr: number) => { painted.n++; painted.dpr.push(dpr); painted.during(); },
}));
const shown = vi.hoisted(() => ({ opts: null as null | { categories: { id: string; cards: () => { preview?: (host: HTMLElement) => void }[] }[] } }));
vi.mock('../src/ui/template-window', () => ({
  showTemplateWindow: (o: typeof shown.opts) => { shown.opts = o; return { closed: new Promise(() => {}) }; },
}));

import { pickTemplate } from '../src/ui/template-gallery';
import { imageFor } from '../src/render/images';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('New Design ▸ a template’s picture', () => {
  it('is drawn again for a screen of another pixel size, and not again for the same one', async () => {
    void pickTemplate();
    const card = shown.opts!.categories.find((c) => c.id !== 'blank')!.cards()[0];
    const host = document.createElement('div');
    Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
    card.preview!(host);
    await vi.waitFor(() => expect(painted.n).toBe(1));
    card.preview!(host);
    await tick(20);
    expect(painted.n).toBe(1);
    Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
    card.preview!(host);
    await vi.waitFor(() => expect(painted.n).toBe(2));
    expect(painted.dpr).toEqual([1, 2]);
  });
});

describe('New Design ▸ a template’s picture drawn while a picture in it is still loading', () => {
  it('is not kept with its grey box, so the next time it is drawn again', async () => {
    void pickTemplate();
    const card = shown.opts!.categories.find((c) => c.id !== 'blank')!.cards()[0];
    const host = document.createElement('div');
    // (a screen of a pixel size no other test draws for, so nothing is kept for it yet)
    Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true });
    // (a picture asked for while painting that hasn't loaded: drawn as a grey box)
    painted.during = () => { imageFor('data:image/png;base64,bm90LWxvYWRlZA=='); };
    const n0 = painted.n;
    card.preview!(host);
    await vi.waitFor(() => expect(painted.n).toBe(n0 + 1));
    painted.during = () => {};
    card.preview!(host);
    await vi.waitFor(() => expect(painted.n).toBe(n0 + 2));
  });
});
