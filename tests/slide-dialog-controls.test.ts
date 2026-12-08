// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { defaultView } from '../src/deck/guides';
import { defaultMaster, WIDE } from '../src/deck/deck';
import { gridAndGuides } from '../src/ui/slide-guides';
import { editHandoutMaster, editNotesMaster } from '../src/ui/notes-page-view';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

const dialog = () => document.querySelector<HTMLDialogElement>('dialog.ask:last-of-type')!;
const field = <T extends Element>(d: Element, name: string, selector: string) => d.querySelector<T>(`[data-field="${name}"] ${selector}`)!;

describe('slide dialog dependencies', () => {
  it('enables custom grid spacing only for Custom and keeps the entered value', async () => {
    const view = defaultView(WIDE);
    const result = gridAndGuides(view, { grid: false, smart: true }, { units: 'in', from: 'centre' }, WIDE);
    const d = dialog();
    const spacing = field<HTMLSelectElement>(d, 'spacing', 'select');
    const custom = field<HTMLInputElement>(d, 'custom', 'input');
    expect(custom.disabled).toBe(true);
    expect(custom.value).toBe('7.2');
    expect([...spacing.options].filter((o) => o.value !== 'custom').every((o) => o.textContent!.endsWith(' pt'))).toBe(true);
    spacing.value = 'custom';
    spacing.dispatchEvent(new Event('change', { bubbles: true }));
    expect(custom.disabled).toBe(false);
    custom.value = '8.25';
    spacing.value = '9';
    spacing.dispatchEvent(new Event('change', { bubbles: true }));
    expect(custom.disabled).toBe(true);
    spacing.value = 'custom';
    spacing.dispatchEvent(new Event('change', { bubbles: true }));
    expect(custom.value).toBe('8.25');
    d.querySelector('form')!.requestSubmit();
    expect((await result)!.view.grid).toBe(8.25);
  });
  it('opens an existing custom grid spacing for editing', async () => {
    const view = { ...defaultView(WIDE), grid: 8.25 };
    const result = gridAndGuides(view, { grid: false, smart: true }, { units: 'in', from: 'centre' }, WIDE);
    const d = dialog();
    expect(field<HTMLSelectElement>(d, 'spacing', 'select').value).toBe('custom');
    expect(field<HTMLInputElement>(d, 'custom', 'input').disabled).toBe(false);
    d.querySelector('form')!.requestSubmit();
    expect((await result)!.view.grid).toBe(8.25);
  });
  it.each([editNotesMaster, editHandoutMaster])('gates the date format in %s', async (edit) => {
    const result = edit(defaultMaster());
    const d = dialog();
    const date = field<HTMLInputElement>(d, 'date', 'input');
    const format = field<HTMLSelectElement>(d, 'dateFormat', 'select');
    expect(format.disabled).toBe(true);
    date.checked = true;
    date.dispatchEvent(new Event('change', { bubbles: true }));
    expect(format.disabled).toBe(false);
    format.value = 'datetime4';
    date.checked = false;
    date.dispatchEvent(new Event('change', { bubbles: true }));
    expect(format.disabled).toBe(true);
    d.querySelector('form')!.requestSubmit();
    const master = await result;
    expect(master!.notesHF).toMatchObject({ date: false, dateFormat: 'datetime4' });
  });
});
