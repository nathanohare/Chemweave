// @vitest-environment jsdom
//
// Copy as SVG of a picture cut to a shape or with its background removed (Picture Format): the
// copy holds the picture as shown, never the whole original, even when its effects picture could
// not be made (its image not decoded in time, or not decodable). Here no image decodes (jsdom), so
// the effects picture is never there; the wait for it is cut short.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/render/picture-fx', async (importOriginal) => {
  const m = await importOriginal<typeof import('../src/render/picture-fx')>();
  return { ...m, fxPicturesReady: vi.fn(async () => undefined) };
});

import { Doc } from '../src/model';
import { drawingSvgToShare, documentPictureSvgToShare } from '../src/io/clipboard';

// (a PNG's signature and header, ISO/IEC 15948, 4 x 1 pixels; the bytes after it mark it in the copy)
const ORIGINAL = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 1, 0x4f, 0x52, 0x49, 0x47));

describe('Copy as SVG of a picture whose effects could not be made', () => {
  it('leaves out a picture cut to a shape rather than copying the whole original', async () => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } }));
    const got = await drawingSvgToShare(d, null);
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(1);
  });

  it('leaves out a picture with its background removed rather than copying the whole original', async () => {
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 10, src: ORIGINAL, px: { w: 4, h: 1 }, fx: { bg: {} } }));
    const got = await drawingSvgToShare(d, null);
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(1);
  });

  it('in a Document, copies a picture cut to a shape through its effects, not as the original', async () => {
    const got = await documentPictureSvgToShare({ kind: 'picture', src: ORIGINAL, w: 40, h: 10, px: { w: 4, h: 1 }, fx: { shape: 'ellipse' } });
    expect(got?.svg ?? '').not.toContain(ORIGINAL.slice(22));
    expect(got?.missed).toBe(1);
  });

  it('in a Document, still copies a picture with no effects as itself', async () => {
    const got = await documentPictureSvgToShare({ kind: 'picture', src: ORIGINAL, w: 40, h: 10 });
    expect(got?.svg).toContain(ORIGINAL);
    expect(got?.missed).toBe(0);
  });
});
