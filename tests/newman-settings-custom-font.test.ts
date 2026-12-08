// @vitest-environment jsdom
//
// Settings ▸ Newman Projections: a substituent label font that is not in Chemweave's font list
// (set in an older version, or a font of the computer's own) is shown and kept by Apply, not
// dropped to "Same as drawing captions".

import { describe, expect, it } from 'vitest';
import { DEFAULT_NEWMAN_PREFS, type NewmanPrefs } from '../src/design/newman-prefs';
import { newmanSettings } from '../src/ui/newman-settings';

HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.scrollIntoView ??= () => {};

describe('Newman Settings with a font not in the list', () => {
  it('shows the font and keeps it on Apply after another change', async () => {
    const now: NewmanPrefs = { ...DEFAULT_NEWMAN_PREFS, look: { ...DEFAULT_NEWMAN_PREFS.look, text: { auto: false, font: 'Example Custom Font' } } };
    let applied: NewmanPrefs | null = null;
    const done = newmanSettings(now, { projections: () => {}, chart: () => {} }, (p) => { applied = p; }, 0);
    const d = document.querySelector<HTMLDialogElement>('dialog.newman-settings')!;
    expect(d.querySelector('.ns-font-label')!.textContent).toBe('Example Custom Font');
    const dot = d.querySelector<HTMLInputElement>('input[name=dot]')!;
    dot.checked = !dot.checked;
    dot.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await done;
    expect(applied!.look.text?.font).toBe('Example Custom Font');
    expect(applied!.look.dot).toBe(dot.checked);
  });
});
