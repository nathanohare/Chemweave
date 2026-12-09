// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { ask } from '../src/ui/ask';
import * as dialogHost from '../src/ui/dialog-host';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('grows and shrinks an items box while preserving its value', async () => {
  vi.spyOn(dialogHost, 'showDialog').mockImplementation((dialog) => {
    document.body.append(dialog);
  });
  const result = ask('Items', [
    { name: 'items', label: 'Items', type: 'textarea', value: 'One\nTwo\nThree\nFour', growRows: true },
  ]);
  const dialog = document.querySelector<HTMLDialogElement>('dialog.ask')!;
  const box = dialog.querySelector('textarea')!;
  expect(box.rows).toBe(4);
  box.value = Array.from({ length: 12 }, (_, i) => `Item ${i}`).join('\n');
  box.dispatchEvent(new Event('input', { bubbles: true }));
  expect(box.rows).toBe(8);
  box.value = 'One\nTwo';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  expect(box.rows).toBe(3);
  dialog.querySelector('form')!.requestSubmit();
  expect(await result).toEqual({ items: 'One\nTwo' });
});
