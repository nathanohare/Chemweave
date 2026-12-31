// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { SettingsWindow, findPages, type SettingsPage } from '../src/ui/settings-window';
import { ask } from '../src/ui/ask';

(HTMLDialogElement.prototype as unknown as { show: () => void }).show = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.scrollIntoView ??= () => {};

const page = (id: string, title: string, words: string): SettingsPage => ({ id, title, words, open: () => {} });
const pages = [
  page('general', 'General', 'groups linked text reviewer'),
  page('drawing', 'Drawing', 'methyl axial charges'),
  page('style', 'Drawing Style', 'bond length journal'),
  page('online', 'Online', 'pubchem updates'),
];

describe('finding a page in Settings', () => {
  it('lists every page with nothing typed', () => {
    expect(findPages(pages, '  ').map((p) => p.id)).toEqual(['general', 'drawing', 'style', 'online']);
  });

  it('finds pages by their settings, title matches first', () => {
    expect(findPages(pages, 'pubchem').map((p) => p.id)).toEqual(['online']);
    expect(findPages(pages, 'drawing').map((p) => p.id)).toEqual(['drawing', 'style']);
    expect(findPages(pages, 'Bond JOURNAL').map((p) => p.id)).toEqual(['style']);
    expect(findPages(pages, 'axial pubchem')).toEqual([]);
  });
});

const flushFrames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

describe('SettingsWindow footer, search icon, wide pages and initial focus', () => {
  it('places initial focus on the dialog instead of Find a setting, includes the search icon, and toggles sw-wide', async () => {
    document.body.replaceChildren();
    const sw = new SettingsWindow([
      {
        id: 'general', title: 'General', words: 'startup',
        open: () => ask('General', [{ name: 'author', label: 'User name', value: '' }]).then(() => {}),
      },
      { id: 'hotkeys', title: 'Keyboard Shortcuts', words: 'keys', wide: true, open: () => {} },
    ]);
    sw.open('general');
    await flushFrames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    expect(document.activeElement).toBe(win);
    expect(document.activeElement).not.toBe(win.querySelector('.sw-search'));
    expect(win.querySelector('.sw-search-wrap svg.sw-search-icon')).toBeTruthy();
    expect(win.classList.contains('sw-wide')).toBe(false);
    // typing straight away still goes to Find a setting (a shortcut or Space does not)
    win.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
    expect(document.activeElement).toBe(win);
    win.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }));
    expect(document.activeElement).toBe(win.querySelector('.sw-search'));
    win.focus();
    // (and from a page name too, not only the window itself)
    const pageBtn = win.querySelector<HTMLButtonElement>('.sw-list button[data-page="general"]')!;
    pageBtn.focus();
    pageBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', bubbles: true }));
    expect(document.activeElement).toBe(win.querySelector('.sw-search'));
    win.focus();

    win.querySelector<HTMLButtonElement>('.sw-list button[data-page="hotkeys"]')!.click();
    await flushFrames();
    expect(win.classList.contains('sw-wide')).toBe(true);
    await sw.close();
  });

  it("clears a page's own search box with Esc before it closes", async () => {
    document.body.replaceChildren();
    const sw = new SettingsWindow([{ id: 'general', title: 'General', words: 'startup', open: () => ask('General', [{ name: 'author', label: 'User name', value: '' }]).then(() => {}) }]);
    sw.open('general');
    await flushFrames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!, find = document.createElement('input');
    find.type = 'search';
    find.value = 'yield';
    win.append(find);
    const esc = () => find.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    esc();
    expect(find.value).toBe('');
    expect(win.open).toBe(true);
    esc();
    await flushFrames();
    expect(win.open).toBe(false);
  });

  it('closes immediately via the footer Close button when clean and prompts when unapplied changes exist', async () => {
    document.body.replaceChildren();
    const sw = new SettingsWindow([
      {
        id: 'general', title: 'General', words: 'startup',
        open: () => ask('General', [{ name: 'author', label: 'User name', value: '' }]).then(() => {}),
      },
    ]);
    sw.open('general');
    await flushFrames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    const closeBtn = win.querySelector<HTMLButtonElement>('.sw-foot .sw-close-btn')!;
    expect(closeBtn.textContent).toBe('Close');
    closeBtn.click();
    await flushFrames();
    expect(sw.isOpen).toBe(false);

    sw.open('general');
    await flushFrames();
    const input = win.querySelector<HTMLInputElement>('[data-field="author"] input')!;
    input.value = 'Researcher';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    closeBtn.click();
    await flushFrames();
    const prompt = win.querySelector<HTMLDialogElement>('dialog.sw-unapplied')!;
    expect(prompt).toBeTruthy();
    prompt.querySelector<HTMLButtonElement>('[data-a="discard"]')!.click();
    await flushFrames();
    expect(sw.isOpen).toBe(false);
  });
});
