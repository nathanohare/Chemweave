// @vitest-environment jsdom
//
// The right-click menus of text: the arrow keys in the Canvas text menu, and where typing goes on after a Fix in an SI Project.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { checkSpelling, spellingMenu } from '../src/ui/si-spell';

const wait = (): Promise<void> => new Promise((r) => { setTimeout(r, 5); });
afterEach(() => { document.body.replaceChildren(); });

describe('the right-click menu of text on the Canvas', () => {
  function caption(): { ed: CaptionEditor; field: HTMLTextAreaElement; items: HTMLButtonElement[] } {
    const host = document.createElement('div');
    document.body.append(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'H2O and NH3' }] }, {}, () => {}, 0);
    ed.ed.setCaret(5);
    ed.contextMenu({ x: 47.5, y: -3 }, 0, 0);
    return { ed, field: host.querySelector('textarea')!, items: [...document.querySelectorAll<HTMLButtonElement>('.text-menu button')] };
  }
  const key = (k: string): void => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); };
  it('stays open, with the text, as the arrow keys go through it, and its fix is made', async () => {
    const { ed, field, items } = caption();
    key('ArrowDown');
    await wait();
    expect([document.activeElement, ed.isOpen, document.querySelector('.text-menu') !== null]).toEqual([items[0], true, true]);
    key('ArrowDown');
    await wait();
    expect([document.activeElement, ed.isOpen]).toEqual([items[1], true]);
    key('ArrowUp');
    items[0].click();
    await wait();
    expect([document.activeElement, ed.isOpen, document.querySelector('.text-menu')]).toEqual([field, true, null]);
    expect(ed.ed.t.runs.map((r) => r.text)).toEqual(['H2O and NH', '3']);
  });
  it('Escape goes back to the text, and the keys going elsewhere from the menu end the editing', async () => {
    const a = caption();
    key('ArrowDown');
    key('Escape');
    await wait();
    expect([document.activeElement, a.ed.isOpen, document.querySelector('.text-menu')]).toEqual([a.field, true, null]);
    const b = caption(), other = document.createElement('input');
    document.body.append(other);
    key('ArrowDown');
    other.focus();
    await wait();
    expect([b.ed.isOpen, document.querySelector('.text-menu')]).toEqual([false, null]);
  });
});

describe('typing after a Fix in an SI Project', () => {
  const said: string[] = [];
  beforeAll(() => {
    Object.assign(globalThis, { CSS: { highlights: new Map() }, Highlight: class extends Set<Range> {} });
    Range.prototype.getClientRects = () => [{ left: 0, right: 10, top: 0, bottom: 10 }] as unknown as DOMRectList;
    // (what the browser's editing does, as far as a Fix needs it: text typed at a caret inside a subscript is subscript)
    document.queryCommandState = (command: string) => !!getSelection()!.anchorNode?.parentElement?.closest(command === 'subscript' ? 'sub' : 'sup');
    document.execCommand = ((command: string, _ui: boolean, value: string) => {
      const r = getSelection()!.getRangeAt(0);
      if (command === 'insertHTML') { r.deleteContents(); r.insertNode(document.createRange().createContextualFragment(value)); } else said.push(command);
      return true;
    }) as typeof document.execCommand;
  });
  it.each([['PdCl2', 'PdCl<sub>2</sub>', ['subscript']], ['PdCl2 was added', 'PdCl<sub>2</sub> was added', ['subscript']], ['H2O was added', 'H<sub>2</sub>O was added', []]])('%s: goes on beside the line, not in the subscript', (text, html, commands) => {
    said.length = 0;
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.contentEditable = 'true';
    box.tabIndex = 0;
    box.innerHTML = text;
    document.body.append(box);
    checkSpelling(box);
    spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }));
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith('Fix:'))!.click();
    expect([box.innerHTML, said]).toEqual([html, commands]);
  });
});
