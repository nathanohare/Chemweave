// @vitest-environment jsdom
//
// Chart pane: Escape in a text box of the settings (the title, an axis label) does not close the pane (the box
// keeps the key: the settings' boxes stop keydown at themselves), and an Escape outside a box still does.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { openChartPane, closeChartPane, type ChartBinding } from '../src/ui/chart-editor';

describe('Escape in the chart pane settings', () => {
  let frames: FrameRequestCallback[] = [];
  const run = () => { for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('keeps the pane while a settings text box has the key; Escape outside a box closes it', () => {
    let now: ChartBox | null = newChartBox('column');
    const b: ChartBinding = {
      current: () => now,
      commit: (x) => { now = sizedBox(x, x.chart.w, x.chart.h); },
      remove: () => { now = null; },
      undo: () => {}, redo: () => {}, closed: () => {},
    };
    openChartPane(b, () => {});
    run();
    const pane = document.getElementById('chart-pane')!;
    const boxes = [...pane.querySelectorAll<HTMLInputElement>('.cpane-settings input:not([type=checkbox]):not([type=color])')];
    expect(boxes.length).toBeGreaterThan(2);
    for (const box of boxes) {
      box.focus();
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(pane.hidden).toBe(false);
    }
    pane.querySelector('.cpane-head')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(pane.hidden).toBe(true);
  });
});
