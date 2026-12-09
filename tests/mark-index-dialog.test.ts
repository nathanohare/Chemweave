// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { DocFile } from '../src/document/doc-file';
import { newDocument } from '../src/document/document';
import { DocIndexUI } from '../src/ui/doc-index-ui';

HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
HTMLDialogElement.prototype.close ??= function () { this.open = false; };

describe('Mark Index Entry', () => {
  it('enables the cross-reference only for that option and retains its text', async () => {
    const file = new DocFile(newDocument());
    const ui = new DocIndexUI({ file: () => file, flash() {}, focus() {}, insertObject: () => 0 });
    const done = ui.markEntry();
    const dialog = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    const kind = dialog.querySelector<HTMLSelectElement>('[data-field="kind"] select')!;
    const see = dialog.querySelector<HTMLInputElement>('[data-field="see"] input')!;
    const all = dialog.querySelector<HTMLElement>('[data-field="all"]')!;

    expect(see.disabled).toBe(true);
    expect(all.querySelector('.ask-name')?.firstChild?.textContent).toBe('Mark All');
    expect(all.querySelector<HTMLElement>('.info-icon')?.dataset.tip).toContain('every paragraph');
    kind.value = 'see';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    expect(see.disabled).toBe(false);
    see.value = 'See example';
    kind.value = 'page';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    expect(see.disabled).toBe(true);
    kind.value = 'see';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    expect(see.value).toBe('See example');
    dialog.querySelector<HTMLButtonElement>('button[type="button"]')!.click();
    await done;
  });
});

describe('Mark Citation', () => {
  it('names Mark All briefly and keeps what it does behind an "i"', async () => {
    const file = new DocFile(newDocument());
    const ui = new DocIndexUI({ file: () => file, flash() {}, focus() {}, insertObject: () => 0 });
    const done = ui.markCitation();
    const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].pop()!;
    const all = dialog.querySelector<HTMLElement>('[data-field="all"]')!;
    expect(all.querySelector('.ask-name')?.firstChild?.textContent).toBe('Mark All');
    expect(all.querySelector<HTMLElement>('.info-icon')?.dataset.tip).toContain('short citation appears');
    dialog.querySelector<HTMLButtonElement>('button[type="button"]')!.click();
    await done;
  });
});
