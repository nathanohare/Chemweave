// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
    // PowerPoint's names for the spacings, smallest first, with the points in brackets
    const named = [...spacing.options].filter((o) => o.value !== 'custom');
    expect(named.map((o) => o.textContent)).toContain('1/8" (9 pt)');
    expect(named.map((o) => o.textContent)).toContain('1 mm (2.83 pt)');
    expect(named.map((o) => o.textContent)).toContain('1 cm (28.35 pt)');
    const pts = named.map((o) => Number(o.value));
    expect(pts).toEqual([...pts].sort((a, b) => a - b));
    expect(spacing.options[spacing.options.length - 1].textContent).toBe('Custom');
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
  it('fills the Custom spacing box with the grid spacing rounded', async () => {
    const view = { ...defaultView(WIDE), grid: 72 / 2.54 / 10 };
    const result = gridAndGuides(view, { grid: false, smart: true }, { units: 'in', from: 'centre' }, WIDE);
    const d = dialog();
    expect(field<HTMLInputElement>(d, 'custom', 'input').value).toBe('2.835');
    d.querySelector<HTMLButtonElement>('.ask-buttons button:not(.primary)')!.click();
    expect(await result).toBeNull();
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

describe('buttons turned off look off', () => {
  it('in References on Slide and Manage Rules, as in Reuse Slides and Set Up Show', () => {
    const css = readFileSync(join(__dirname, '..', 'src', 'app.css'), 'utf8');
    for (const d of ['dialog.slide-refs-dialog', 'dialog.cf-manage']) {
      expect(css).toContain(`${d} button:disabled { opacity: 0.5; cursor: default; }`);
    }
  });
});
