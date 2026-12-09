// @vitest-environment jsdom
// A field that is switched off by another's value (Expand Generic Structure: the R fields while the
// R-Group Table's compounds are chosen): dimmed and not typed into, but its value still comes back.

import { describe, it, expect } from 'vitest';
import { ask } from '../src/ui/ask';
import { askMapFormat } from '../src/ui/map-format';
import { mapBoxStyle } from '../src/style';

// jsdom has no showModal
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

describe('a field with disabledWhen', () => {
  it('is off from the start when its condition holds, comes on when another field changes, and keeps its value', async () => {
    const got = ask('Disable', [
      { name: 'mode', label: 'Groups', value: 'table', options: [{ value: 'table', label: 'Table' }, { value: 'every', label: 'Every' }] },
      { name: 'r', label: 'R1', value: 'Me, Et', disabledWhen: (v) => v.mode === 'table' },
      { name: 'other', label: 'Other', value: 'x' },
    ]);
    const d = document.querySelector('dialog.ask:last-of-type')!;
    const r = d.querySelector<HTMLInputElement>('[data-field="r"] input')!;
    const row = d.querySelector('[data-field="r"]')!;
    const sel = d.querySelector('select')!;
    expect(r.disabled).toBe(true);
    expect(row.classList.contains('ask-off')).toBe(true);
    expect(d.querySelector<HTMLInputElement>('[data-field="other"] input')!.disabled).toBe(false);
    // the first box to type in is not the switched-off one
    expect(document.activeElement).not.toBe(r);
    sel.value = 'every';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(r.disabled).toBe(false);
    expect(row.classList.contains('ask-off')).toBe(false);
    sel.value = 'table';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(r.disabled).toBe(true);
    d.querySelector('form')!.requestSubmit();
    expect(await got).toEqual({ mode: 'table', r: 'Me, Et', other: 'x' });
  });
});

describe('Map Number Format', () => {
  it('switches Fill color off while Fill is cleared, keeping its value', () => {
    // jsdom has no 2D canvas: the preview draws on a stand-in that does nothing
    const ctx: object = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
    HTMLCanvasElement.prototype.getContext = (() => ctx) as unknown as HTMLCanvasElement['getContext'];
    void askMapFormat(mapBoxStyle({ fill: '', pattern: 'none' }));
    const d = [...document.querySelectorAll('dialog.ask')].pop()!;
    const fill = d.querySelector<HTMLInputElement>('[data-field="fill"] input')!;
    const on = d.querySelector<HTMLInputElement>('[data-field="fillOn"] input')!;
    expect(fill.disabled).toBe(true);
    const kept = fill.value;
    on.checked = true;
    on.dispatchEvent(new Event('change', { bubbles: true }));
    expect(fill.disabled).toBe(false);
    expect(fill.value).toBe(kept);
  });
});

describe('a compact single-field window', () => {
  it('uses the compact layout and returns the selected value', async () => {
    const got = ask('Compound Number', [{
      name: 'which', label: 'Compound', value: 'new', compact: true,
      options: [{ value: 'new', label: 'A new compound (1)' }],
    }]);
    const d = document.querySelector<HTMLDialogElement>('dialog.ask-compact')!;
    expect(d).not.toBeNull();
    d.querySelector('form')!.requestSubmit();
    expect(await got).toEqual({ which: 'new' });
  });
});
