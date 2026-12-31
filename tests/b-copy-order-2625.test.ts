// @vitest-environment jsdom
//
// Copies asked for one after another, in the Windows app, whose clipboard can wait (coordinators issues 2625 and 2660).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chemweave', configurable: true });
  // (jsdom measures no text)
  (globalThis as Record<string, unknown>).OffscreenCanvas = class { getContext() { return { measureText: (s: string) => ({ width: 50 * s.length }) }; } };
  return { writes: [] as Uint8Array[], hidden: new Set<string>(), pictures: 0, refuse: 0 };
});
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    if (cmd === 'clipboard_write' && app.refuse) { app.refuse--; throw new Error('in use'); }
    if (cmd === 'clipboard_write') { app.writes.push(new Uint8Array(args as Uint8Array)); return null; }
    if (cmd !== 'clipboard_read') return null;
    const last = app.writes.at(-1), k = last && (args as { names: string[] }).names.map((n) => unpackFormats(last).find(([name]) => name === n && !app.hidden.has(n))).find((x) => x);
    return k ? packFormats([k]) : new Uint8Array(0);
  },
}));
// (jsdom has no canvas: the bitmap beside the metafile is stood in for)
vi.mock('../src/render/picture', async (orig) => {
  const m = await orig<typeof import('../src/render/picture')>();
  return { ...m, recordPicture: (...a: Parameters<typeof m.recordPicture>) => { app.pictures++; return m.recordPicture(...a); }, pictureCanvas: () => ({ canvas: { width: 1, height: 1 }, dpi: 300 }), canvasDib: () => new Uint8Array(44) };
});

import { Doc } from '../src/model';
import { emptyTable } from '../src/table';
import * as clipboard from '../src/io/clipboard';
import { packFormats } from '../src/io/clipboard';
const { copyDrawing, copySvg, forgetCopy, unpackFormats } = clipboard;
// (found rather than imported, so on code without it the tests fail on what they check)
const copyInTurn = (make: (turn: number) => Promise<unknown>) => ((clipboard as Partial<typeof clipboard>).copyInTurn ?? ((f: typeof make) => f((clipboard as unknown as { copyTurnNow(): number }).copyTurnNow())))(make);

const SVG = (id: string) => `<svg xmlns="http://www.w3.org/2000/svg" id="${id}"/>`;
const water = (): Doc => { const d = new Doc(); d.bulk(() => { d.addAtom(0, 0, 8); }); return d; };
const text = () => app.writes.map((w) => unpackFormats(w).map(([k, v]) => (k === 'image/svg+xml' ? new TextDecoder().decode(v) : k)).join());
/** The page's clipboard, whose text writes are answered by hand. */
let answers: { take: () => void; refuse: () => void }[] = [];
beforeEach(() => {
  answers = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>((ok, no) => { answers.push({ take: ok, refuse: () => no(new Error('refused')) }); }) } });
});
afterEach(() => { app.writes.length = 0; app.hidden.clear(); forgetCopy(); });
const soon = () => new Promise((r) => { setTimeout(r, 5); });

describe('Copy as SVG', () => {
  it('asked for twice copies the second, though the first is ready sooner', async () => {
    let ready = (_: string) => {};
    const first = copyInTurn(async (turn) => { await soon(); return copySvg(SVG('one'), null, turn); });
    const second = copyInTurn(async (turn) => copySvg(await new Promise<string>((r) => { ready = r; }), null, turn));
    await soon(); await soon();
    ready(SVG('two'));
    expect(await second).toBe('Copied as SVG.');
    expect(await first).toContain('Not copied');
    expect(text()).toEqual([SVG('two')]);
  });
  it('is copied when a text copied before it is refused meanwhile', async () => {
    await copyDrawing(water(), null);
    app.writes.length = 0;
    const words = navigator.clipboard.writeText('CCO').catch(() => 'refused');
    const svg = copyInTurn(async (turn) => { answers[0].refuse(); await words; return copySvg(SVG('one'), null, turn); });
    expect(await svg).toBe('Copied as SVG.');
    expect(text()).toEqual([SVG('one')]);
  });
  it('that the clipboard does not take leaves a drawing being copied to be copied', async () => {
    const drawing = copyDrawing(water(), null);
    app.refuse = 1;
    await expect(copyInTurn((turn) => copySvg(SVG('one'), null, turn))).rejects.toThrow();
    expect(await drawing).toMatch(/^Copied/);
    expect(app.writes).toHaveLength(1);
  });
  it('that finds nothing to copy leaves a drawing being copied to be copied', async () => {
    const drawing = copyDrawing(water(), null);
    await copyInTurn(async () => null);
    expect(await drawing).toMatch(/^Copied/);
    expect(app.writes).toHaveLength(1);
  });
});

describe('a drawing still being copied when text is copied', () => {
  it('is copied when the text is refused, and not when it is taken', async () => {
    for (const taken of [false, true]) {
      app.writes.length = 0;
      const drawing = copyDrawing(water(), null), words = navigator.clipboard.writeText('CCO').then(() => 'taken', () => 'refused');
      await soon();
      if (taken) answers.at(-1)!.take(); else answers.at(-1)!.refuse();
      expect(await words).toBe(taken ? 'taken' : 'refused');
      expect(await drawing).toMatch(taken ? /^Not copied/ : /^Copied/);
      expect(app.writes).toHaveLength(taken ? 0 : 1);
    }
  });
});

it('a drawing with no bonds is drawn once for its copy', async () => {
  const doc = new Doc();
  doc.bulk(() => { for (let k = 0; k < 3; k++) doc.addCaption({ x: 0, y: k * 20, runs: [{ text: 'Example' }], justify: 'left' }); });
  app.pictures = 0;
  expect(await copyDrawing(doc, null)).toMatch(/^Copied/);
  expect(app.pictures).toBe(1);
});

it('an empty table of two columns pastes back as the table that was copied', async () => {
  const doc = new Doc();
  doc.bulk(() => { doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: 120, y2: 40, table: emptyTable(2, 2, 10) } as never); });
  await copyDrawing(doc, null);
  // (as where the app's own formats are lost on the way, through a remote desktop say)
  for (const k of unpackFormats(app.writes[0]).map(([name]) => name)) if (!['HTML Format', 'CF_UNICODETEXT'].includes(k)) app.hidden.add(k);
  expect((await clipboard.readNativeClipboard()).kind).toBe('drawing');
});
