// @vitest-environment jsdom
// The spreadsheet grid, its cells and the clipboard: problems found by using the app in a browser (#1579).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showTemplateWindow } from '../src/ui/template-window';
import { rig, settleFrames, stubBrowser, type Rig } from './review-batch12-harness';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

type Box = { x: number; y: number; w: number; h: number };
interface Drawn { text: string; x: number; y: number; font: string; clip: Box | null }
/** What the grid drew: each piece of text and each picture, with the box it was clipped to. */
let texts: Drawn[] = [], images: { x: number; y: number; w: number; h: number; clip: Box | null }[] = [];

/** A canvas that notes what is drawn on it (every letter 6 px wide; text runs from its left). */
function recordDrawing(): void {
  let clip: Box | null = null, path: Box | null = null, at = { x: 0, y: 0 };
  const stack: { clip: Box | null; at: { x: number; y: number } }[] = [];
  const state: Record<string, unknown> = {
    save: () => { stack.push({ clip, at: { ...at } }); },
    restore: () => { const s = stack.pop(); if (s) { clip = s.clip; at = s.at; } },
    beginPath: () => { path = null; },
    rect: (x: number, y: number, w: number, h: number) => { path = { x: x + at.x, y: y + at.y, w, h }; },
    clip: () => {
      if (!path) return;
      const a = clip, b: Box = path;
      if (!a) { clip = b; return; }
      const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
      clip = { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
    },
    translate: (x: number, y: number) => { at = { x: at.x + x, y: at.y + y }; },
    fillText: (text: string, x: number, y: number) => { texts.push({ text, x: x + at.x, y: y + at.y, font: String(state.font), clip }); },
    drawImage: (_: unknown, x: number, y: number, w: number, h: number) => { images.push({ x: x + at.x, y: y + at.y, w, h, clip }); },
    measureText: (t: string) => ({ width: 6 * String(t).length }),
  };
  const ctx = new Proxy(state, { get: (t, k) => (k in t ? t[k as string] : k === 'canvas' ? document.createElement('canvas') : () => undefined), set: (t, k, v) => { t[k as string] = v; return true; } });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
}

/** Draw the grid now, and keep only what this drawing drew. */
function drawNow(r: Rig): void {
  r.mode.view.refresh();
  texts = []; images = [];
  r.mode.view.draw();
}

beforeEach(() => { stubBrowser(); recordDrawing(); });
afterEach(() => { settleFrames(); vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('1579 ▸ the window with templates over a new file', () => {
  const ways: [string, (root: HTMLElement) => void][] = [
    ['Esc', (root) => root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['its x', (root) => root.querySelector<HTMLElement>('.tw-close')!.click()],
    ['the blank file\'s card', (root) => root.querySelector<HTMLElement>('.tw-card')!.click()],
  ];
  it.each(ways)('gives the new file the keyboard when it is closed with %s', async (_, close) => {
    const grid = document.createElement('div');
    grid.tabIndex = 0;
    document.body.append(grid);
    showTemplateWindow({
      mode: 'sheet', title: 'New Spreadsheet', initialCard: 'b', focusFile: () => grid.focus(),
      categories: [{ id: 'a', name: 'A', cards: () => [{ id: 'b', name: 'Blank spreadsheet', preview: () => {}, pick: () => {} }] }],
    });
    await tick(5);
    const root = document.querySelector<HTMLElement>('.template-window')!;
    expect(root.contains(document.activeElement)).toBe(true);
    close(root);
    await tick();
    expect(document.querySelector('.template-window')).toBeNull();
    expect(document.activeElement).toBe(grid);
  });

  it('leaves the keyboard in a box clicked outside it', async () => {
    const grid = document.createElement('div'), box = document.createElement('input');
    grid.tabIndex = 0;
    document.body.append(grid, box);
    const w = showTemplateWindow({ mode: 'sheet', title: 'New Spreadsheet', focusFile: () => grid.focus(), categories: [{ id: 'a', name: 'A', cards: () => [] }] });
    await tick(5);
    box.focus();
    w.close();
    expect(document.activeElement).toBe(box);
  });
});

describe('1579 ▸ the bottom of a cell\'s text', () => {
  /** The size of a CSS font in pixels. */
  const px = (font: string) => Number(/([\d.]+)px/.exec(font)![1]);

  it.each([1, 0.5, 2])('is drawn whole for a formula\'s lowered numbers at %f times', (zoom) => {
    const r = rig();
    r.wb.edit('Type', () => { r.wb.sheet.setInput(0, 0, 'PdCl2'); r.wb.sheet.setInput(0, 1, 'yield'); });
    r.mode.view.setZoom(zoom);
    drawNow(r);
    const two = texts.find((t) => t.text === '2' && t.clip)!, pd = texts.find((t) => t.text === 'PdCl')!;
    expect(two.y).toBeGreaterThan(pd.y);
    // (a digit stands on its baseline)
    expect(two.y).toBeLessThanOrEqual(two.clip!.y + two.clip!.h);
    // plain text beside it stays on the same line
    expect(texts.find((t) => t.text === 'yield')!.y).toBe(pd.y);
  });

  it.each([11, 20, 36, 72])('leaves room for g and p at %i pt, in the grid and while it is edited', (size) => {
    const r = rig();
    r.wb.edit('Type', () => { r.wb.sheet.setInput(0, 0, 'Typical yield (g)'); r.wb.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { size }); });
    drawNow(r);
    const t = texts.find((x) => x.text === 'Typical yield (g)')!;
    // (Calibri and Carlito: descent 512 of 2048 units, the hhea table's; a quarter of the size)
    expect(t.y + px(t.font) * 0.25).toBeLessThanOrEqual(t.clip!.y + t.clip!.h);
    expect(t.y - px(t.font) * 0.75).toBeGreaterThanOrEqual(t.clip!.y);
    r.mode.view.editCell();
    const box = document.querySelector<HTMLElement>('.sh-input')!;
    // (the box's border is 2 px, and its font's ascent 0.95 of the size where the browser gives none)
    expect(parseFloat(box.style.top) + 2 + parseFloat(box.style.paddingTop) + px(t.font) * 0.95).toBeCloseTo(t.y, 0);
  });

  it('grows the row for a larger part of the text', () => {
    const r = rig();
    r.wb.edit('Type', () => r.wb.sheet.setCell(0, 0, { input: 'a big word', runs: [{ text: 'a ' }, { text: 'big', size: 28 }, { text: ' word' }] }));
    drawNow(r);
    const big = texts.find((x) => x.text === 'big')!;
    expect(big.y - px(big.font) * 0.75).toBeGreaterThanOrEqual(big.clip!.y);
    expect(big.y + px(big.font) * 0.25).toBeLessThanOrEqual(big.clip!.y + big.clip!.h);
  });
});
