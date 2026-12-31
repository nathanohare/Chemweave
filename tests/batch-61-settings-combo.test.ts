// @vitest-environment jsdom
//
// [C] batch 61 (coordinators #1206): Esc in a suggestion list inside Settings closes the list, not
// Settings. Fails before its fix.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ai from '../src/ai/link';
import { aiSettingsDialog } from '../src/ui/ai-settings';
import { SettingsWindow } from '../src/ui/settings-window';
import { installCombos } from '../src/ui/combo';

HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
HTMLElement.prototype.scrollIntoView ??= () => {};
const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('Settings ▸ AI and Online', () => {
  it('Esc in the Model suggestion list closes the list, not Settings', async () => {
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(() => run(0), 0));
    vi.spyOn(ai, 'aiModels').mockResolvedValue(['example-model', 'other-model']);
    const prefs: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'compatible', model: 'example-model', base: 'http://localhost:11434/v1' };
    installCombos();
    const settings = new SettingsWindow([{ id: 'ai', title: 'AI and Online', words: '', open: () => aiSettingsDialog(prefs, () => {}, { pubchem: true, setPubchem: () => {} }) }], null);
    settings.open();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    let combo: HTMLInputElement | undefined;
    for (let i = 0; i < 100 && !combo; i++) { await tick(10); combo = win.querySelector<HTMLInputElement>('.sw-pane input[data-combo]') ?? undefined; }
    expect(combo).toBeTruthy();
    combo!.focus();
    await vi.waitFor(() => { expect(document.querySelector('.combo-list')).not.toBeNull(); });
    combo!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(document.querySelector('.combo-list')).toBeNull();
    expect(settings.isOpen).toBe(true);
  });
});
