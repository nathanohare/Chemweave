// @vitest-environment jsdom
//
// Paste in a document: a picture the same size as the one copied here last is that picture only
// when it looks the same (coordinators, outside review of #1128).
import { describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun } from '../src/document/document';

const PNG64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG = 'data:image/png;base64,' + PNG64;
const bytes = Uint8Array.from(atob(PNG64), (c) => c.charCodeAt(0));
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const copyEvent = () => {
  const e = new Event('copy', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: vi.fn() } });
  return e;
};

async function copyThenPaste(pastedLooks: number[]) {
  const black = new Array(3072).fill(0);
  const copyPicture = vi.fn(async (_s: string, _c: unknown, _t: unknown, _w: unknown, sized?: (px: { w: number; h: number; thumbs?: number[][] | null }) => void) => { sized?.({ w: 1, h: 1, thumbs: [black] }); return 'Copied the picture.'; });
  const readPaste = vi.fn(async () => ({ picture: { bytes, mime: 'image/png' } }));
  const pastedThumb = vi.fn(async () => pastedLooks);
  const { dm, f, ta } = await docMode({ runs: [{ text: 'See ' }, objectRun(5, {}), { text: ' here.' }], paras: [{}], objects: { 5: { kind: 'picture', src: PNG, w: 300, h: 300, px: { w: 1, h: 1 }, alt: 'Copied one' } } as never }, { copyPicture, readPaste, pastedThumb, flash: vi.fn() } as never);
  f.ed.select(4, 5);
  ta.dispatchEvent(copyEvent());
  await settle();
  f.ed.select(11, 11);
  await (dm as never as { paste(e: null): Promise<void> }).paste(null);
  await settle();
  return Object.values((f.t as never as { objects: Record<string, { kind: string; alt?: string }> }).objects).filter((o) => o.kind === 'picture');
}

describe('Paste in a document ▸ a picture the same size as the one copied', () => {
  it('is pasted as the new picture when it looks different', async () => {
    const pics = await copyThenPaste(new Array(3072).fill(255));
    expect(pics.length).toBe(2);
    expect(pics.filter((p) => p.alt === 'Copied one').length).toBe(1);
  }, 60000);
  it('is the copied picture, with its settings, when it looks the same', async () => {
    const pics = await copyThenPaste(new Array(3072).fill(2));
    expect(pics.filter((p) => p.alt === 'Copied one').length).toBe(2);
  }, 60000);
});

describe('Paste in a document ▸ telling two line drawings of the same size apart', () => {
  it('needs every part of the thumbnail close, not the average', async () => {
    const { sameThumb } = await import(/* @vite-ignore */ ['..', 'src', 'io', 'picture-thumb'].join('/'));
    const white = new Array(3072).fill(255);
    // one bond moved: a few places differ a lot, the rest not at all
    const moved = white.slice();
    for (const i of [100, 101, 102, 500, 501, 502]) moved[i] = 40;
    expect(sameThumb(white, moved)).toBe(false);
    // the same picture written again by the system clipboard: every value off by a little
    expect(sameThumb(white, white.map((v) => v - 3))).toBe(true);
  });
});
