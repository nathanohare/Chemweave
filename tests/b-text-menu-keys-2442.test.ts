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
  const at = (): string | null => document.querySelector('.text-menu .at')?.textContent ?? null;
  it('has its items gone through with the arrow keys while the text is typed in, and Enter makes the fix', async () => {
    const { ed, field, items } = caption();
    key('ArrowDown');
    await wait();
    expect([document.activeElement, ed.isOpen, at(), field.getAttribute('aria-activedescendant')]).toEqual([field, true, items[0].textContent, items[0].id]);
    key('ArrowDown');
    expect(at()).toBe(items[1].textContent);
    key('ArrowUp');
    key('Enter');
    await wait();
    expect([document.activeElement, ed.isOpen, document.querySelector('.text-menu'), field.getAttribute('aria-activedescendant')]).toEqual([field, true, null, null]);
    expect(ed.ed.t.runs.map((r) => r.text)).toEqual(['H2O and NH', '3']);
  });
  it('Escape closes it, and any other key closes it and goes to the text', () => {
    const a = caption();
    key('ArrowDown');
    key('Escape');
    expect([document.activeElement, a.ed.isOpen, at()]).toEqual([a.field, true, null]);
    a.ed.contextMenu({ x: 47.5, y: -3 }, 0, 0);
    const now = a.ed.ed.t.runs.length;
    key('ArrowDown');
    key('Home');
    expect([document.querySelector('.text-menu'), a.ed.isOpen, a.ed.ed.t.runs.length]).toEqual([null, true, now]);
  });
});

describe('typing after a Fix in an SI Project', () => {
  const said: string[] = [];
  beforeAll(() => {
    Object.assign(globalThis, { CSS: { highlights: new Map() }, Highlight: class extends Set<Range> {} });
    Range.prototype.getClientRects = () => [{ left: 0, right: 10, top: 0, bottom: 10 }] as unknown as DOMRectList;
    // (what the browser's editing does, as far as a Fix needs it: text typed at a caret inside a subscript is subscript, and
    // a space that the text put in at the end of a paragraph starts with is dropped)
    document.queryCommandState = (command: string) => !!getSelection()!.anchorNode?.parentElement?.closest(command === 'subscript' ? 'sub' : 'sup');
    document.execCommand = ((command: string, _ui: boolean, value: string) => {
      const r = getSelection()!.getRangeAt(0);
      if (command === 'insertHTML') { r.deleteContents(); r.insertNode(document.createRange().createContextualFragment(value.replace(/^((?:<[^>]*>)*) /, '$1'))); } else said.push(command);
      return true;
    }) as typeof document.execCommand;
  });
  it.each([['PdCl2', 'PdCl<sub>2</sub>', ['subscript']], ['PdCl2 was added', 'PdCl<sub>2</sub> was added', ['subscript']], ['PdCl2 and PdCl2', 'PdCl<sub>2</sub> and PdCl<sub>2</sub>', ['subscript']], ['H2O was added', 'H<sub>2</sub>O was added', []], ['1.2mmol of PdCl2', '1.2 mmol of PdCl<sub>2</sub>', ['subscript']], ['1.2<b>mmol</b>', '1.2<b> mmol</b>', []], ['x<sup>a PdCl2</sup>', 'x<sup>a PdCl<sub>2</sub></sup>', ['subscript']], ['x<span style="vertical-align: super;">a PdCl2</span>', 'x<span style="vertical-align: super;">a PdCl<sub>2</sub></span>', ['subscript']]])('%s: goes on beside the line, not in the subscript', (text, html, commands) => {
    said.length = 0;
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.contentEditable = 'true';
    box.tabIndex = 0;
    box.innerHTML = `<div>${text}</div>`;
    document.body.append(box);
    checkSpelling(box);
    spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }));
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith(/PdCl2.*PdCl2|mmol of/.test(text) ? 'Fix All' : 'Fix:'))!.click();
    // (jsdom leaves the bold it emptied behind)
    expect([box.innerHTML.replace('<b></b>', ''), said]).toEqual([`<div>${html}</div>`, commands]);
  });
});
