// @vitest-environment jsdom
//
// File ▸ Drawing Style (batch 818):
//   - a bond length typed with "Scale line widths and font sizes proportionally" on fills every
//     box within its range (no line width past 5 pt), so what is shown is what Apply keeps.
// (Plumbing tests: the numbers are the window's own ranges, not chemistry.)

import { describe, expect, it } from 'vitest';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { STYLE_PRESETS } from '../src/drawing-styles';
import type { DocStyle } from '../src/style';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };
globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;

const open = (current: DocStyle) => {
  document.body.replaceChildren();
  const got = editDrawingStyle({ current, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
  const dlg = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
  return { got, dlg };
};
const box = (dlg: HTMLElement, k: string) => dlg.querySelector<HTMLInputElement>(`input[data-span="${k}"]`)!;
const type = (input: HTMLInputElement, v: string) => {
  input.dispatchEvent(new Event('focus'));
  input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
};
const apply = (dlg: HTMLElement) => dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));

describe('Drawing Style: scaling with the bond length', () => {
  it('keeps each scaled number within its box’s range', async () => {
    const { got, dlg } = open({ ...STYLE_PRESETS[0].style, bondLength: 14.4, lineWidth: 2, hashSpacing: 4 });
    type(box(dlg, 'bondLength'), '72');
    // five times as long: 2 pt lines would be 10 pt and 4 pt hash spacing 20 pt; the boxes go to 5 and 10
    expect(Number(box(dlg, 'lineWidth').value)).toBe(5);
    expect(Number(box(dlg, 'hashSpacing').value)).toBe(10);
    for (const i of dlg.querySelectorAll<HTMLInputElement>('input[type=number]')) {
      if (i.value === '' || i.min === '' || i.max === '') continue;
      expect(Number(i.value), i.dataset.span ?? i.getAttribute('aria-label') ?? '').toBeLessThanOrEqual(Number(i.max));
      expect(Number(i.value), i.dataset.span ?? i.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(Number(i.min));
    }
    apply(dlg);
    const st = (await got)!.style;
    expect(st.lineWidth).toBe(5);
    expect(st.bondLength).toBe(72);
  });
});
