// @vitest-environment jsdom
//
// Batch 837, File ▸ New Design's gallery: a template's picture, kept so going back to a category is
// instant, is drawn again for a screen of another pixel size (a window moved to another screen),
// instead of the one drawn for the first screen being stretched.

import { describe, expect, it, vi } from 'vitest';

const painted = vi.hoisted(() => ({ n: 0, dpr: [] as number[] }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (_c: unknown, _w: number, _h: number, dpr: number) => { painted.n++; painted.dpr.push(dpr); },
}));
const shown = vi.hoisted(() => ({ opts: null as null | { categories: { id: string; cards: () => { preview?: (host: HTMLElement) => void }[] }[] } }));
vi.mock('../src/ui/template-window', () => ({
  showTemplateWindow: (o: typeof shown.opts) => { shown.opts = o; return { closed: new Promise(() => {}) }; },
}));

import { pickTemplate } from '../src/ui/template-gallery';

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
