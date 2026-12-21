// @vitest-environment jsdom
// The spreadsheet grid, its cells and the clipboard: problems found by using the app in a browser (#1579).

import { afterEach, describe, expect, it } from 'vitest';
import { showTemplateWindow } from '../src/ui/template-window';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

afterEach(() => { document.body.replaceChildren(); });

describe('1579 ▸ the window with templates over a new file', () => {
  const ways: [string, (root: HTMLElement) => void][] = [
    ['Esc', (root) => root.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['its x', (root) => root.querySelector<HTMLElement>('.tw-close')!.click()],
    ['the blank file\'s card', (root) => root.querySelector<HTMLElement>('.tw-card')!.click()],
  ];
  it.each(ways)('gives the new file the keyboard when it is closed with %s', async (_, close) => {
    const grid = document.createElement('div');
    grid.tabIndex = 0;
    document.body.append(grid);
    showTemplateWindow({
      mode: 'sheet', title: 'New Spreadsheet', initialCard: 'b', focusFile: () => grid.focus(),
      categories: [{ id: 'a', name: 'A', cards: () => [{ id: 'b', name: 'Blank spreadsheet', preview: () => {}, pick: () => {} }] }],
    });
    await tick(5);
    const root = document.querySelector<HTMLElement>('.template-window')!;
    expect(root.contains(document.activeElement)).toBe(true);
    close(root);
    await tick();
    expect(document.querySelector('.template-window')).toBeNull();
    expect(document.activeElement).toBe(grid);
  });

  it('leaves the keyboard in a box clicked outside it', async () => {
    const grid = document.createElement('div'), box = document.createElement('input');
    grid.tabIndex = 0;
    document.body.append(grid, box);
    const w = showTemplateWindow({ mode: 'sheet', title: 'New Spreadsheet', focusFile: () => grid.focus(), categories: [{ id: 'a', name: 'A', cards: () => [] }] });
    await tick(5);
    box.focus();
    w.close();
    expect(document.activeElement).toBe(box);
  });
});
