// @vitest-environment jsdom
//
// Copy in the desktop app on Windows (batch 1310): the drawing inside the copied picture leaves out
// what is hidden, as the drawing was when it was copied, not as it is changed while the copy waits
// for a picture with effects to be ready.
import { describe, expect, it, vi } from 'vitest';

const during = vi.hoisted(() => ({ edit: null as (() => void) | null, waits: 0 }));
vi.hoisted(() => Object.defineProperty(globalThis.navigator, 'userAgent', { value: 'Windows', configurable: true }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock('../src/render/picture-fx', async (orig) => ({ ...(await orig<object>()), fxPicturesReady: async () => { during.waits++; during.edit?.(); } }));
const held = vi.hoisted(() => [] as (string | undefined)[][]);
vi.mock('../src/io/picture-embed', async (orig) => {
  const real = await orig<typeof import('../src/io/picture-embed')>();
  return { ...real, embedDrawingOf: (...a: Parameters<typeof real.embedDrawingOf>) => { const d = real.embedDrawingOf(...a); held.push([...d.captions.values()].map((c) => c.runs.map((r) => r.text).join('')).sort()); return d; } };
});

const asked = vi.hoisted(() => [] as unknown[][]);
vi.mock('../src/chem/off-screen-stereo', async (orig) => {
  const real = await orig<typeof import('../src/chem/off-screen-stereo')>();
  return { ...real, stereoReady: (docs: Iterable<import('../src/model').Doc>, most?: number) => { asked.push([...docs].map((d) => d.captions.size)); return real.stereoReady(docs, most); } };
});

import { Doc } from '../src/model';
import { copyDrawing, nativeClipboard } from '../src/io/clipboard';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function drawing() {
  const d = new Doc();
  let secret = 0;
  d.edit('make', () => {
    d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: PNG, px: { w: 4, h: 1 }, fx: { recolor: { kind: 'grey' } } } as never);
    d.addCaption({ x: 0, y: 40, runs: [{ text: 'Shown' }], justify: 'left' });
    secret = d.addCaption({ x: 0, y: 60, runs: [{ text: 'Hidden' }], justify: 'left' }).id;
    d.updateCaption(secret, { hidden: true } as never);
  });
  return { d, secret };
}

describe('Copy of a drawing with something hidden, changed while the copy waits', () => {
  it('holds in its picture what was shown when it was copied', async () => {
    expect(nativeClipboard).toBe(true);
    const { d, secret } = drawing();
    // (the hidden caption is shown again, and another one added, while the picture is made ready)
    during.edit = () => { during.edit = null; d.edit('change', () => { d.updateCaption(secret, { hidden: undefined } as never); d.addCaption({ x: 0, y: 80, runs: [{ text: 'Later' }], justify: 'left' }); }); };
    await copyDrawing(d, null).catch(() => undefined); // (jsdom draws no bitmap)
    expect(during.waits).toBeGreaterThan(0);
    expect(held).toEqual([['Shown']]);
  });
  it('goes on when an empty text box is copied meanwhile', async () => {
    const empty = new Doc();
    empty.edit('make', () => empty.addCaption({ x: 0, y: 0, runs: [{ text: '' }], justify: 'left' }));
    let later: Promise<string> | null = null;
    during.edit = () => { during.edit = null; later = copyDrawing(empty, null); };
    const said = await copyDrawing(drawing().d, null).catch(() => 'went on to the bitmap, which jsdom draws none of');
    expect(await later).toMatch(/nothing/i);
    expect(said).not.toMatch(/something else was copied/i);
  });
  it('waits for the stereo labels of the drawing inside its picture too', async () => {
    asked.length = 0;
    await copyDrawing(drawing().d, null).catch(() => undefined); // (jsdom draws no bitmap)
    // (the copy with the hidden caption, and the one without it)
    expect(asked[0]).toEqual([2, 1]);
  });
  it('copies nothing from an empty drawing', async () => {
    held.length = 0;
    const said = await copyDrawing(new Doc(), null);
    expect(said).toMatch(/nothing/i);
    expect(held).toEqual([]);
  });
});
