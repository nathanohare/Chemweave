// @vitest-environment jsdom
//
// [C] batch 60: App shell, desktop and settings lows (coordinators #1207). Each test fails before
// its fix.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/deck/turn-render', () => ({
  Turner: class { reach = 10; centre = { x: 0, y: 0 }; constructor(private d: unknown) {} at() { return this.d; } },
}));
import { Doc } from '../src/model';
import * as kb from '../src/ui/knowledge-base';
import { askKeyViews } from '../src/ui/key-views';
import { axisView } from '../src/deck/turn3d';
import { modalWindowOpen } from '../src/ui/window-drop';
import * as lint from '../scripts/lint-ui-text.mjs';

const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

describe('Knowledge Base', () => {
  it('reads a text cell padded with thousands of spaces at once', () => {
    const cell = 'ca' + ' '.repeat(80000) + 'x';
    const t0 = performance.now();
    expect(kb.minusSigns(cell)).toBe(cell);
    expect(performance.now() - t0).toBeLessThan(250);
    // (a value after a word still gets its minus sign)
    expect(kb.minusSigns('ca.   -40')).toContain('−40');
  });
});

describe('3-D Rotation: Key Views', () => {
  it('takes a time typed as 0 as the shortest, 0.2 s, not the time before', async () => {
    document.body.replaceChildren();
    const got = askKeyViews({ base: new Doc(), views: [axisView('y', 60), axisView('y', 120)], dur: 3 });
    document.querySelector<HTMLInputElement>('input[name=dur]')!.value = '0';
    document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await got)!.dur).toBe(0.2);
  });
});

describe('Dropping files with a window open', () => {
  it('is not refused by a tool window opened beside the work in a browser without :modal', () => {
    document.body.replaceChildren();
    const tool = document.createElement('dialog');
    tool.setAttribute('open', '');
    document.body.append(tool);
    const real = Element.prototype.matches;
    Element.prototype.matches = function (this: Element, sel: string) { if (sel === ':modal') throw new SyntaxError('unknown pseudo-class'); return real.call(this, sel); };
    try {
      expect(modalWindowOpen()).toBe(false);
      // (a window modal-guard marks as modal still is one)
      tool.classList.add('is-modal');
      expect(modalWindowOpen()).toBe(true);
    } finally {
      Element.prototype.matches = real;
    }
  });
});

describe('UI text check of the desktop app', () => {
  it('reads a nested block comment in a Rust file as one comment', () => {
    const rsStrings = (lint as unknown as { rsStrings: (s: string) => { text: string }[] }).rsStrings;
    const got = rsStrings('/* a /* b */ "Cancelled." */\nfn main() { say("Saved the file."); }\n');
    expect(got.map((s) => s.text)).toEqual(['Saved the file.']);
  });
});
