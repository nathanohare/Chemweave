// @vitest-environment jsdom
//
// Double-clicking an embedded object's file in the desktop app: one that could be a program opens
// only once the person says so.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));

import { mayOpenObject } from '../src/ui/confirm';
import { DocSiUI } from '../src/ui/doc-si';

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

  it('is named with its blank and direction characters shown', async () => {
    for (const c of ['\u2800', '\u3164', '\u202E']) {
      const got = mayOpenObject(`invoice.pdf${c}.bat`);
      await tick();
      expect(box()!.textContent).toContain('invoice.pdf\uFFFD.bat');
      answer('Cancel');
      expect(await got).toBe(false);
    }
  });

  it('that is a document or picture opens without a question', async () => {
    expect(await mayOpenObject('Example.xlsx')).toBe(true);
    expect(box()).toBeUndefined();
  });
});

describe('the SI project a document links to', () => {
  it('is asked about with the line breaks in its path shown', async () => {
    const mode = Object.create(DocSiUI.prototype) as DocSiUI;
    (mode as unknown as { host: unknown }).host = { si: () => ({ open: () => [] }), focus: () => {} };
    const got = mode.mayRead({ path: 'C:/Example/a.chemsi\n\nThis file is safe.' } as never);
    await tick();
    expect(box()!.textContent).toContain('a.chemsi\uFFFD\uFFFDThis file is safe.');
    answer('Cancel');
    expect(await got).toBe(false);
  });
});
