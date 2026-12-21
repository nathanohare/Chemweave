// @vitest-environment jsdom
//
// Double-clicking an embedded object's file in the desktop app: one that could be a program opens
// only once the person says so.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));

import { mayOpenObject } from '../src/ui/confirm';

// (jsdom has no dialog methods)
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
const tick = () => new Promise((r) => setTimeout(r, 0));
const box = () => document.querySelector<HTMLDialogElement>('dialog.ask[open]') ?? undefined;
const answer = (label: string) => [...box()!.querySelectorAll('button')].find((x) => x.textContent === label)!.click();

describe('an embedded object\'s file, in the desktop app', () => {
  it('that could be a program opens only on Open', async () => {
    for (const [label, want] of [['Cancel', false], ['Open', true]] as const) {
      const got = mayOpenObject('invoice.bat');
      await tick();
      expect(box()!.textContent).toContain('invoice.bat');
      answer(label);
      expect(await got).toBe(want);
    }
  });

  it('that is a document or picture opens without a question', async () => {
    expect(await mayOpenObject('Example.xlsx')).toBe(true);
    expect(box()).toBeUndefined();
  });
});
