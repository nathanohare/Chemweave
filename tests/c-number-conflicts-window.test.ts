// @vitest-environment jsdom
//
// The window Number Compounds asks with before it replaces a text that may not be a number (the maintainer's
// decision, coordinators #1754; what is asked about: tests/decisions/1754-number-compounds-asks.test.ts).
import { afterEach, describe, expect, it } from 'vitest';
import type { NumberConflict } from '../src/chem/compound-numbers';
import { askNumberConflicts } from '../src/ui/number-conflicts';

HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
afterEach(() => { document.body.replaceChildren(); });

describe('Replace These Texts?', () => {
  it('the window gives the texts to leave, and nothing when it is closed', async () => {
    const list: NumberConflict[] = [
      { caption: 1, atoms: [], from: '95', to: '1', maybeYield: true }, { caption: 2, atoms: [], from: '12a', to: '2', maybeYield: false }];
    const open = () => { const p = askNumberConflicts(list, () => null), d = document.querySelector('dialog')!; return { p, d, button: (t: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === t)! }; };
    let w = open();
    expect([...w.d.querySelectorAll('tbody tr')].map((r) => [...r.querySelectorAll('td')].slice(2).map((c) => c.textContent))).toEqual([['95', '1'], ['12a', '2']]);
    // (one that may be a yield starts as kept)
    expect([...w.d.querySelectorAll<HTMLInputElement>('tbody input')].map((b) => b.checked)).toEqual([false, true]);
    w.button('Number').click();
    expect(await w.p).toEqual(new Set([1]));
    w = open();
    w.button('Replace All').click();
    w.button('Number').click();
    expect(await w.p).toEqual(new Set());
    w = open();
    w.button('Keep All').click();
    w.button('Number').click();
    expect(await w.p).toEqual(new Set([1, 2]));
    w = open();
    w.button('Cancel').click();
    expect(await w.p).toBeNull();
  });
});
