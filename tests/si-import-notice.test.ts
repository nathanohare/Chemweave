// @vitest-environment jsdom
// Import SI says that it is a work in progress before a file is chosen, until that is turned off.
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { parseSiPreviewLook, siPreviewPrefs } from '../src/ui/mode-prefs';
import { IMPORT_LIMITS } from '../src/ui/si-import-notice';
import './doc-mode-harness';
import { makeMode, modalWindows } from './review-batch06-helpers';

beforeAll(modalWindows);
const pick = vi.fn(async () => []), save = vi.fn();
const start = (): Promise<void> => (makeMode({ pickFiles: pick }) as unknown as { importSi(): Promise<void> }).importSi();
const notice = (): HTMLDialogElement | null => document.querySelector('dialog.import-notice');
const button = (name: string): HTMLButtonElement => [...notice()!.querySelectorAll('button')].find((b) => b.textContent === name)!;
const never = (): HTMLInputElement => notice()!.querySelector<HTMLInputElement>('input[type=checkbox]')!;
beforeEach(() => { notice()?.remove(); pick.mockClear(); save.mockClear(); siPreviewPrefs.importNotice = true; siPreviewPrefs.save = save; });

it('lists the known limitations, and Continue goes on to the file', async () => {
  const done = start();
  await vi.waitFor(() => expect(notice()).not.toBeNull());
  expect(pick).not.toHaveBeenCalled();
  expect(notice()!.querySelector('p.muted')!.textContent).toMatch(/Compare every compound with the original/);
  expect([...notice()!.querySelectorAll('.ask-points li')].map((l) => l.textContent)).toEqual([...IMPORT_LIMITS]);
  expect([document.activeElement, document.getElementById(notice()!.getAttribute('aria-describedby')!)]).toEqual([button('Continue'), notice()!.querySelector('p.muted')]);
  button('Continue').click();
  await done;
  expect(pick).toHaveBeenCalledTimes(1);
  expect([siPreviewPrefs.importNotice, save.mock.calls.length]).toEqual([true, 0]);
});
it('Cancel imports nothing, and another import can be started', async () => {
  for (let i = 0; i < 2; i++) {
    const done = start();
    await vi.waitFor(() => expect(notice()).not.toBeNull());
    never().checked = true;
    button('Cancel').click();
    await done;
    expect(notice()).toBeNull();
  }
  expect([pick.mock.calls.length, siPreviewPrefs.importNotice]).toEqual([0, true]);
});
it('“Don’t show this again” is kept in the settings', async () => {
  const done = start();
  await vi.waitFor(() => expect(notice()).not.toBeNull());
  never().click();
  button('Continue').click();
  await done;
  expect([siPreviewPrefs.importNotice, save.mock.calls.length]).toEqual([false, 1]);
  await start();
  expect([notice(), pick.mock.calls.length]).toEqual([null, 2]);
  expect([parseSiPreviewLook({}).importNotice, parseSiPreviewLook({ importNotice: false }).importNotice]).toEqual([true, false]);
});
