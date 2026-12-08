// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { defaultRefLook } from '../src/deck/slide-refs';
import { citeFormat } from '../src/document/cite-styles';
import { blankRef } from '../src/document/references';
import { editHandoutMaster, editNotesMaster } from '../src/ui/notes-page-view';
import { editSlideRefs } from '../src/ui/slide-refs-dialog';
import { setUpShow } from '../src/ui/show-setup-dialog';

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  document.body.replaceChildren();
});

describe('slide dialog controls', () => {
  it('gates the date format in both masters and preserves its value', async () => {
    const master = Deck.blank(new Doc()).master;
    for (const edit of [editNotesMaster, editHandoutMaster]) {
      const result = edit(master);
      const dialog = document.querySelector('dialog')!;
      const date = dialog.querySelector<HTMLInputElement>('[data-field="date"] input')!;
      const format = dialog.querySelector<HTMLSelectElement>('[data-field="dateFormat"] select')!;
      const initial = format.value;
      expect(format.disabled).toBe(true);
      date.checked = true;
      date.dispatchEvent(new Event('change', { bubbles: true }));
      expect(format.disabled).toBe(false);
      date.checked = false;
      date.dispatchEvent(new Event('change', { bubbles: true }));
      expect(format.disabled).toBe(true);
      dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      expect((await result)!.notesHF!.dateFormat).toBe(initial);
    }
  });

  it('shows the inherited font without making it an override and accepts an edited font', async () => {
    const master = Deck.blank(new Doc()).master;
    const first = editNotesMaster(master);
    let dialog = document.querySelector('dialog')!;
    let font = dialog.querySelector<HTMLInputElement>('[data-field="font"] input')!;
    expect(font.value).toBe(master.bodyFont || 'Arial');
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect((await first)!.notesPage?.font).toBeUndefined();

    const second = editNotesMaster(master);
    dialog = document.querySelector('dialog')!;
    font = dialog.querySelector<HTMLInputElement>('[data-field="font"] input')!;
    font.value = 'Example Font';
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect((await second)!.notesPage?.font).toBe('Example Font');

    // the body font's own name typed in is kept as the notes' font (it no longer follows the body font)
    const third = editNotesMaster(master);
    dialog = document.querySelector('dialog')!;
    font = dialog.querySelector<HTMLInputElement>('[data-field="font"] input')!;
    const body = master.bodyFont || 'Arial';
    for (const typed of ['', body.slice(0, 2), body]) {
      font.value = typed;
      font.dispatchEvent(new Event('input', { bubbles: true }));
    }
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect((await third)!.notesPage?.font).toBe(body);
  });

  it('replaces the empty state with the reference list after managing references, and turns Apply on only with references', async () => {
    const refs = [blankRef('article', 'example')];
    let available = false;
    const result = editSlideRefs({
      refs: () => available ? refs : [],
      format: () => citeFormat('acs'),
      chosen: [], look: defaultRefLook(), footerColor: '#000000', picked: 1,
      manage: async () => { available = true; },
      labels: () => [],
    });
    const dialog = document.querySelector<HTMLDialogElement>('dialog')!;
    expect(dialog.querySelector<HTMLElement>('.slide-refs-list')!.hidden).toBe(true);
    expect(dialog.querySelector<HTMLElement>('.slide-refs-preview')!.hidden).toBe(true);
    const button = (name: string) => [...dialog.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === name)!;
    expect(button('Apply').disabled).toBe(true);
    expect(button('Apply to All').disabled).toBe(true);
    expect(button('Manage References…').disabled).toBe(false);
    dialog.querySelector<HTMLButtonElement>('.slide-refs-manage button')!.click();
    await Promise.resolve();
    expect(dialog.querySelector<HTMLElement>('.slide-refs-list')!.hidden).toBe(false);
    expect(dialog.querySelector<HTMLElement>('.slide-refs-preview')!.hidden).toBe(false);
    expect(button('Apply').disabled).toBe(false);
    expect(button('Apply to All').disabled).toBe(false);
    dialog.querySelector<HTMLButtonElement>('.ask-buttons button')!.click();
    expect(await result).toBeNull();
  });

  it('turns the Set Up Show From and To boxes on only when From is picked, keeping their numbers', async () => {
    const result = setUpShow(undefined, [], 6);
    const dialog = document.querySelector<HTMLDialogElement>('dialog.show-setup')!;
    const [all, range] = [...dialog.querySelectorAll<HTMLInputElement>('input[name="ss-which"]')];
    const [from, to] = [...dialog.querySelectorAll<HTMLInputElement>('input[type="number"]')];
    expect(all.checked).toBe(true);
    expect(from.disabled && to.disabled).toBe(true);
    range.click();
    expect(from.disabled || to.disabled).toBe(false);
    from.value = '2';
    to.value = '4';
    all.click();
    expect(from.disabled && to.disabled).toBe(true);
    expect([from.value, to.value]).toEqual(['2', '4']);
    range.click();
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const got = (await result)!;
    expect([got.from, got.to]).toEqual([2, 4]);
  });
});
