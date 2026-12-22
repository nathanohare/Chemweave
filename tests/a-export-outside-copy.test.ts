// @vitest-environment jsdom
// Two copies in a browser, the first still waiting for its photo (or its SMILES) when the second is
// made: what was copied last is what the clipboard holds.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyDrawing, copyDrawingTold, setSmilesMaker } from '../src/io/clipboard';
import { Doc, type Shape } from '../src/model';

const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
const was = { getContext: proto.getContext, toBlob: proto.toBlob };
const tick = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
let asked: { src: string; onload?: () => void }[] = [], n = 0;
/** What the clipboard holds: its writes, each whole or not at all, in the order they were done. */
let held: Record<string, string>[] = [];

beforeEach(() => {
  asked = []; held = [];
  vi.stubGlobal('Image', class { src = ''; naturalWidth = 4; naturalHeight = 2; width = 4; height = 2; constructor() { asked.push(this as never); } });
  vi.stubGlobal('Path2D', class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
  const ctx: unknown = new Proxy({}, {
    get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5 }) : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) : k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }) : () => ctx),
    set: () => true,
  });
  proto.getContext = () => ctx;
  let made = 0;
  proto.toBlob = (cb: BlobCallback) => cb(new Blob([`png ${++made}`], { type: 'image/png' }));
  class Item { static supports() { return false; } constructor(public items: Record<string, Promise<Blob> | Blob>) {} }
  vi.stubGlobal('ClipboardItem', Item);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    write: async (list: Item[]) => {
      const got = await Promise.all(Object.entries(list[0].items).map(async ([k, v]) => [k, await v] as const));
      held.push(Object.fromEntries(await Promise.all(got.map(async ([k, b]) => [k, await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsText(b); })] as const))));
    },
    writeText: async (t: string) => { held.push({ 'text/plain': t }); },
  } });
});
afterEach(() => { Object.assign(proto, was); setSmilesMaker(null as never); vi.unstubAllGlobals(); });

const drawing = (fill: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('d', () => fill(d)); return d; };
const photo = () => { const src = `data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAYAAAB${String.fromCharCode(65 + n++)}`; return { src, doc: drawing((d) => { d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src, px: { w: 4, h: 2 } } as Omit<Shape, 'id'>); }) }; };
const load = (src: string) => asked.filter((i) => i.src === src).forEach((i) => i.onload?.());
const words = () => drawing((d) => { d.addCaption({ x: 0, y: 0, runs: [{ text: 'SECOND' }], size: 10, bold: false }); });

describe('a copy in a browser made while an earlier one waits', () => {
  it('is not put over by the earlier one once its photo has loaded', async () => {
    const { src, doc } = photo(), first = copyDrawingTold(doc, null);
    await tick(5);
    expect(await copyDrawing(words(), null)).toMatch(/^Copied/);
    expect(held).toHaveLength(1);
    load(src);
    // (nor is a Cut's drawing deleted: the clipboard did not take it)
    expect(await first).toMatchObject({ onClipboard: false, message: 'Not copied: something else was copied after it.' });
    await tick(5);
    expect(held).toHaveLength(1);
  });
  it('nor is text a command copies meanwhile', async () => {
    const { src, doc } = photo(), first = copyDrawing(doc, null);
    await tick(5);
    await navigator.clipboard.writeText('CCO');
    load(src);
    expect(await first).toMatch(/^Not copied/);
    expect(held).toEqual([{ 'text/plain': 'CCO' }]);
  });
  it('is not put over by an earlier one whose SMILES takes longer', async () => {
    const waits: ((s: string) => void)[] = [];
    setSmilesMaker(() => new Promise((ok) => { waits.push(ok); }));
    const chain = (k: number) => drawing((d) => { let last = d.addAtom(0, 0, 6); for (let i = 1; i < k; i++) { const a = d.addAtom(12 * i, 7 * (i % 2), 6); d.addBond(last.id, a.id); last = a; } });
    const first = copyDrawing(chain(2), null), second = copyDrawing(chain(3), null);
    await tick(5);
    expect(waits).toHaveLength(2);
    waits[1]('CCC');
    expect(await second).toMatch(/^Copied/);
    waits[0]('CC');
    expect(await first).toMatch(/^Not copied/);
    expect(held.map((h) => h['text/plain'])).toEqual(['CCC']);
  });
  it('leaves a copy on its own as it was', async () => {
    const { src, doc } = photo(), only = copyDrawing(doc, null);
    await tick(5);
    load(src);
    expect(await only).toMatch(/^Copied the whole drawing/);
    expect(held).toHaveLength(1);
  });
});
