// @vitest-environment jsdom
//
// Issue #953: a picture copied on its own in a document went to the clipboard as its own image
// when its Picture Format settings (a shape it is cut to) could not be worked in, so the copy held
// what the shape hides. Now that copy is refused, with a message, instead.

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/render/images', async (orig) => ({
  ...(await orig<typeof import('../src/render/images')>()),
  // (the picture can't be read here: its shape can't be cut)
  loadImage: () => Promise.reject(new Error('This picture could not be read')),
}));

import { objectRun } from '../src/document/document';

const clipEvent = (kind: string) => {
  const e = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: () => {}, getData: () => '' } });
  return e;
};

describe('#953: a picture copied on its own never holds what its shape hides', () => {
  it('refuses the copy, saying why, rather than copying the picture without its shape', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const copyPicture = vi.fn(async () => 'Copied the picture.');
    const flashes: string[] = [];
    const flash = (m: string) => { flashes.push(m); };
    const crop = { l: 0.1, t: 0, r: 0.1, b: 0 };
    const pic = { kind: 'picture', src: 'data:image/png;base64,AAAA', w: 100, h: 50, px: { w: 200, h: 100 }, crop, fx: { shape: 'ellipse' } };
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic } as never }, { copyPicture, flash });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('copy'));
    await vi.waitFor(() => expect(flashes).toContain('Could not copy the picture with its Picture Format settings.'));
    expect(copyPicture).not.toHaveBeenCalled();
  }, 60000);

  // (Cut: nothing reached the clipboard but this window's own copy, so the picture stays)
  it('leaves the picture in place when it is cut and the copy is refused', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const copyPicture = vi.fn(async () => 'Copied the picture.');
    const flashes: string[] = [];
    const flash = (m: string) => { flashes.push(m); };
    const pic = { kind: 'picture', src: 'data:image/png;base64,AAAA', w: 100, h: 50, px: { w: 200, h: 100 }, fx: { shape: 'ellipse' } };
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic } as never }, { copyPicture, flash });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('cut'));
    await vi.waitFor(() => expect(flashes).toContain('Could not copy the picture with its Picture Format settings. The picture was left in place.'));
    expect(f.t.runs.some((r) => r.obj === 1)).toBe(true);
    expect(copyPicture).not.toHaveBeenCalled();
  }, 60000);

  // (the browser refused the PNG: other programs can't paste it, so Cut doesn't take it away)
  it('leaves the picture in place when it is cut and the browser would not take it', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const copyPicture = vi.fn(async () => 'This browser would not take the picture.');
    const flashes: string[] = [];
    const flash = (m: string) => { flashes.push(m); };
    const pic = { kind: 'picture', src: 'data:image/png;base64,AAAA', w: 100, h: 50, px: { w: 200, h: 100 } };
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic } as never }, { copyPicture, flash });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('cut'));
    await vi.waitFor(() => expect(flashes).toContain('This browser would not take the picture. The picture was left in place.'));
    expect(f.t.runs.some((r) => r.obj === 1)).toBe(true);
  }, 60000);

  it('cuts a picture once it is copied', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const copyPicture = vi.fn(async () => 'Copied the picture.');
    const flashes: string[] = [];
    const flash = (m: string) => { flashes.push(m); };
    const pic = { kind: 'picture', src: 'data:image/png;base64,AAAA', w: 100, h: 50, px: { w: 200, h: 100 } };
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: pic } as never }, { copyPicture, flash });
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('cut'));
    await vi.waitFor(() => expect(flashes).toContain('Cut the picture.'));
    expect(f.t.runs.some((r) => r.obj === 1)).toBe(false);
  }, 60000);
});
