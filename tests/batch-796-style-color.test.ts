// @vitest-environment jsdom
//
// Drawing Style in the Settings window: changing only the ID label's color (a button, not a field)
// turns Apply on, so the change isn't dropped (coordinators #796, from #521).
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { SettingsWindow, type SettingsPage } from '../src/ui/settings-window';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { STYLE_PRESETS } from '../src/drawing-styles';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;
HTMLElement.prototype.scrollIntoView ??= () => {};
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe('a color-only change in Drawing Style (#796, from #521)', () => {
  it('turns Apply on', async () => {
    document.body.replaceChildren();
    const pages: SettingsPage[] = [{
      id: 'style', group: 'Chemistry and Drawing', perFile: true, title: 'Drawing Style', words: 'style',
      open: () => editDrawingStyle({ current: { ...STYLE_PRESETS[0].style }, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false }).then(() => {}),
    }];
    const sw = new SettingsWindow(pages, null, {});
    sw.open('style');
    await tick();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    const apply = [...win.querySelectorAll<HTMLButtonElement>('.sw-foot button')].find((b) => b.textContent === 'Apply')!;
    expect(apply.disabled).toBe(true);
    // the first color button of the ID label and caption rows: a palette color picked
    win.querySelector<HTMLButtonElement>('.colour-button')!.click();
    const cell = document.querySelector<HTMLButtonElement>('.colour-pop .colour-cell[title="#1F5FBF"]')!;
    cell.click();
    await tick();
    expect(apply.disabled).toBe(false);
  });
});
