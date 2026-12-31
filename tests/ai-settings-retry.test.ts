// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import * as ai from '../src/ai/link';
import { aiSettingsDialog } from '../src/ui/ai-settings';
import { SettingsWindow } from '../src/ui/settings-window';

HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.scrollIntoView ??= () => {};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !ok(); i++) await tick(10);
  expect(ok()).toBe(true);
}

it('offers Apply on AI and Online after a failed test, with nothing changed, and tests the model again', async () => {
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => setTimeout(() => run(0), 0));
  let prefs: ai.AiPrefs = { ...ai.DEFAULT_AI, provider: 'compatible', model: 'example-model', base: 'http://localhost:11434/v1' };
  const models = vi.spyOn(ai, 'aiModels').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(['other-model']);
  vi.spyOn(ai, 'aiAsk').mockRejectedValue(new Error('offline'));
  const settings = new SettingsWindow([{ id: 'ai', title: 'AI and Online', words: '', open: () =>
    aiSettingsDialog(prefs, (p) => { prefs = p; }, { pubchem: true, setPubchem: () => {} }) }], null);
  settings.open();
  const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
  const apply = win.querySelector<HTMLButtonElement>('.sw-apply')!;
  const page = () => win.querySelector<HTMLDialogElement>('.sw-pane dialog')!;
  await until(() => !!page()?.querySelector('.ask-name'));
  // (how the page stands is noted a frame after it opens: a change before that would not count as one)
  await until(() => !!(settings as unknown as { start?: unknown }).start);
  const field = (label: string) => [...page().querySelectorAll('.ask-name')].find((n) => n.textContent?.trim().startsWith(label))!
    .closest('label, .ask-row')!.querySelector<HTMLInputElement>('input')!;
  const model = field('Model');
  model.value = 'other-model';
  model.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => !apply.disabled);
  apply.click();
  // the test did not work: its note shows over Settings; leave it with Cancel, and the page is shown again
  const note = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].find((d) => d.textContent?.includes('the test did not work'));
  await until(() => !!note());
  [...note()!.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
  await until(() => !!page()?.querySelector('.ask-name') && field('Model').value === 'other-model' && !apply.disabled);
  expect(prefs.model).toBe('other-model');
  expect(field('Model').value).toBe('other-model');
  expect(apply.disabled).toBe(false);
  apply.click();
  await until(() => [...document.querySelectorAll('dialog.ask')].some((d) => d.textContent?.includes('Linked')));
  expect(models).toHaveBeenCalledTimes(2);
});
