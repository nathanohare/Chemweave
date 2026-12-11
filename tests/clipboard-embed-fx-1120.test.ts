// A Word or PowerPoint object's picture (the EMF the Office program shows) is made from the drawing's pictures as shown:
// one with effects (a mask, a background taken out) is drawn from a decoded copy, and is the whole original photo until its
// image has decoded. The picture must wait for those images before it is recorded, as Copy as SVG does (#1120).
import { describe, it, expect, vi } from 'vitest';

const order: string[] = [];
/** Done while the pictures decode (an edit made meanwhile). */
const during: { edit: (() => void) | null } = { edit: null };
vi.mock('../src/render/picture-fx', async (orig) => {
  const real = await orig<typeof import('../src/render/picture-fx')>();
  return { ...real, fxPicturesReady: vi.fn(async (pics: Iterable<unknown>) => { order.push(`ready:${[...pics].length}`); during.edit?.(); }) };
});
vi.mock('../src/render/picture', async (orig) => {
  const real = await orig<typeof import('../src/render/picture')>();
  return { ...real, recordPicture: vi.fn((...a: Parameters<typeof real.recordPicture>) => { order.push(`record${a[0] && 'shapes' in a[0] ? `:${(a[0] as { shapes: Map<number, unknown> }).shapes.size}` : ''}`); return real.recordPicture(...a); }) };
});

import { Doc } from '../src/model';
import { embeddedPicture, drawingSvgToShare } from '../src/io/clipboard';
import { pptxOptionsWith, type OfficePictureDeps } from '../src/io/office-options';

describe('a Word object\'s picture waits for pictures with effects (#1120)', () => {
  it('waits for a picture with effects to decode before recording the Word object\'s picture', async () => {
    order.length = 0;
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 }, fx: { clear: '#ffffff' } }));
    await embeddedPicture(d, '<CDXML/>').catch(() => undefined);
    expect(order[0]).toBe('ready:1');
    expect(order.findIndex((o) => o.startsWith('record'))).toBeGreaterThan(0);
  });
  it('does not wait when no picture has effects', async () => {
    order.length = 0;
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 } }));
    await embeddedPicture(d, '<CDXML/>').catch(() => undefined);
    expect(order).toEqual([expect.stringMatching(/^record/)]);
  });

  it('waits for them before the picture of a drawing saved to PowerPoint (#1120 review)', async () => {
    order.length = 0;
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 }, fx: { recolor: { kind: 'grey' } } }));
    const deps = { png: async () => new Uint8Array(), svgToPng: async () => new Uint8Array(), chemdraw: () => false } as unknown as OfficePictureDeps;
    await pptxOptionsWith(deps).picture(d).catch(() => undefined);
    expect(order[0]).toBe('ready:1');
    expect(order.findIndex((o) => o.startsWith('record'))).toBeGreaterThan(0);
  });

  it('waits for a recolored picture, which hides nothing, before Copy as SVG (#1120 review)', async () => {
    order.length = 0;
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 }, fx: { recolor: { kind: 'grey' } } }));
    await drawingSvgToShare(d, null).catch(() => undefined);
    expect(order[0]).toBe('ready:1');
    expect(order.findIndex((o) => o.startsWith('record'))).toBeGreaterThan(0);
  });

  it('copies as SVG the drawing as it was when copied, not as edited while its pictures decode (#1147 review)', async () => {
    order.length = 0;
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 }, fx: { recolor: { kind: 'grey' } } }));
    // (another picture added while the first one's effects decode)
    during.edit = () => d.edit('more', () => d.addShape({ kind: 'picture', x1: 100, y1: 0, x2: 140, y2: 20, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 1 } }));
    try { await drawingSvgToShare(d, null).catch(() => undefined); } finally { during.edit = null; }
    expect(order.filter((o) => o.startsWith('record'))).toEqual(['record:1']);
  });
});
