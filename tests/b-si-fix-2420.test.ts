// @vitest-environment jsdom
//
// SI Projects: a Fix or a correction picked from the right-click menu changes the word it names, also right after
// typing or another Fix in the same paragraph. (H2SO4, K2CO3 and PdCl2 are formulas of textbook compounds.)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { checkSpelling, spellingMenu } from '../src/ui/si-spell';

vi.mock('../src/text/spelling', async (orig) => {
  const real = await orig<typeof import('../src/text/spelling')>();
  return { ...real, loadSpeller: async () => new real.Speller({ english: 'the\nthen\nmixture\nwas\nwater\ncooled\nadded', chemistry: '', lab: '' }) };
});

/** The words the mouse is over: jsdom lays nothing out, so a range is "at" the mouse when it holds this word. */
let over = '';
beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.CSS = { highlights: new Map() };
  g.Highlight = class extends Set<Range> {};
  Range.prototype.getClientRects = function (this: Range) {
    return (this.toString() === over ? [{ left: 0, right: 10, top: 0, bottom: 10 }] : []) as unknown as DOMRectList;
  };
  // (what the browser's editing does with the selection, as far as a Fix needs it)
  document.execCommand = ((command: string, _ui: boolean, value: string) => {
    const r = getSelection()!.getRangeAt(0);
    r.deleteContents();
    if (command === 'insertHTML') r.insertNode(document.createRange().createContextualFragment(value));
    else if (command === 'insertText') r.insertNode(document.createTextNode(value));
    else return false;
    return true;
  }) as typeof document.execCommand;
});
beforeEach(() => { over = ''; });
afterEach(() => { document.body.replaceChildren(); });

const boxOf = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.className = 'si-rich';
  box.contentEditable = 'true';
  box.tabIndex = 0;
  box.innerHTML = html;
  document.body.append(box);
  checkSpelling(box);
  return box;
};
const rightClick = (box: HTMLElement, word: string): boolean => {
  over = word;
  return spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }));
};
const pick = (start: string): void => { [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith(start))!.click(); };
/** Text typed at the start of the box's first text. */
const typeFirst = (box: HTMLElement, text: string): void => { (document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode() as Text).insertData(0, text); };

describe('a Fix right after the paragraph changed', () => {
  it('changes the formula it names when text was just typed before it', () => {
    const box = boxOf('Then H2SO4 was added.');
    typeFirst(box, 'Cooled. ');
    expect(rightClick(box, 'H2SO4')).toBe(true);
    pick('Fix:');
    expect(box.innerHTML).toBe('Cooled. Then H<sub>2</sub>SO<sub>4</sub> was added.');
  });
  it('changes the formula it names when the text changed while the menu was open', () => {
    const box = boxOf('Then H2SO4 was added.');
    rightClick(box, 'H2SO4');
    typeFirst(box, 'Cooled. ');
    pick('Fix:');
    expect(box.innerHTML).toBe('Cooled. Then H<sub>2</sub>SO<sub>4</sub> was added.');
  });
  it('changes the right one after another Fix that added a space before it', () => {
    const box = boxOf('Then 5mL and K2CO3 with PdCl2 there.');
    rightClick(box, '5mL');
    pick('Fix:');
    const spaced = box.innerHTML;
    expect(spaced).toMatch(/^Then 5\s?(&nbsp;)?mL and K2CO3 with PdCl2 there\.$/);
    rightClick(box, 'PdCl2');
    pick('Fix:');
    rightClick(box, 'K2CO3');
    pick('Fix:');
    expect(box.innerHTML).toBe(spaced.replace('K2CO3', 'K<sub>2</sub>CO<sub>3</sub>').replace('PdCl2', 'PdCl<sub>2</sub>'));
  });
  it('changes the one clicked of two the same, in its own paragraph', () => {
    const box = boxOf('<div>First PdCl2 here.</div><div>PdCl2 and more PdCl2 there.</div>');
    const last = box.lastElementChild!.firstChild as Text;
    const rects = Range.prototype.getClientRects;
    Range.prototype.getClientRects = function (this: Range) { return (this.startContainer === last && this.startOffset > 5 ? [{ left: 0, right: 10, top: 0, bottom: 10 }] : []) as unknown as DOMRectList; };
    try {
      last.insertData(0, 'Now ');
      spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5 }));
    } finally { Range.prototype.getClientRects = rects; }
    // (the mouse is over the second of its two, which starts past "Now PdCl2")
    pick('Fix:');
    expect(box.innerHTML).toBe('<div>First PdCl2 here.</div><div>Now PdCl2 and more PdCl<sub>2</sub> there.</div>');
  });
  it('changes nothing when the formula is gone', () => {
    const box = boxOf('Then H2SO4 was added.');
    rightClick(box, 'H2SO4');
    box.textContent = 'Then water was added.';
    pick('Fix:');
    expect(box.innerHTML).toBe('Then water was added.');
  });
  it('changes the one clicked of two the same in one paragraph, and nothing once that one is gone', () => {
    for (const gone of [false, true]) {
      const box = boxOf('');
      box.innerHTML = 'PdCl2 and more PdCl2 there.';
      const text = box.firstChild as Text, rects = Range.prototype.getClientRects;
      Range.prototype.getClientRects = function (this: Range) { return (this.startOffset > 5 ? [{ left: 0, right: 10, top: 0, bottom: 10 }] : []) as unknown as DOMRectList; };
      try { spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5 })); } finally { Range.prototype.getClientRects = rects; }
      if (gone) text.replaceData(15, 5, 'water'); else text.insertData(0, 'Now then again, ');
      pick('Fix:');
      expect(box.innerHTML).toBe(gone ? 'PdCl2 and more water there.' : 'Now then again, PdCl2 and more PdCl<sub>2</sub> there.');
      box.remove();
    }
  });
  it('is not offered in a box that is read-only, whose problem is still named', () => {
    const box = boxOf('Then H2SO4 was added.');
    box.contentEditable = 'false';
    expect(rightClick(box, 'H2SO4')).toBe(true);
    expect([...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith('Fix:'))!.disabled).toBe(true);
  });
  it('leaves a word underlined that the click put the caret after', async () => {
    const box = boxOf('Then H2SO4 and PdCl2');
    getSelection()!.collapse(box.firstChild, box.textContent!.length);
    spellingMenu(box, new MouseEvent('contextmenu', { clientX: 500, clientY: 5 }));
    await new Promise((r) => { setTimeout(r, 5); });
    const drawn = (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('si-format')!;
    expect([...drawn].map((r) => r.toString())).toEqual(['H2SO4', 'PdCl2']);
  });
  it('is offered for a word the click put the caret at the end of', () => {
    const box = boxOf('Then H2SO4 was added.');
    getSelection()!.collapse(box.firstChild, 'Then H2SO4'.length);
    expect(rightClick(box, 'H2SO4')).toBe(true);
  });
});

describe('the right-click menu of text on the Canvas', () => {
  /** A caption with its menu open on the second of two formulas. */
  const caption = (): { ed: CaptionEditor; field: HTMLTextAreaElement } => {
    const host = document.createElement('div');
    document.body.append(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'H2O and NH3' }] }, {}, () => {}, 0);
    ed.ed.setCaret(5);
    ed.contextMenu({ x: 47.5, y: -3 }, 0, 0);
    expect(document.querySelector('.text-menu')).not.toBeNull();
    return { ed, field: host.querySelector('textarea')! };
  };
  it('closes when an input method starts, or text comes without a key, as its fixes are for the text as it was', () => {
    const a = caption();
    a.field.dispatchEvent(new CompositionEvent('compositionstart'));
    expect(document.querySelector('.text-menu')).toBeNull();
    const b = caption();
    b.field.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'a', cancelable: true }));
    expect(document.querySelector('.text-menu')).toBeNull();
  });
});

describe('a spelling correction right after the paragraph changed', () => {
  it('replaces the word it names, and nothing when that word is gone', async () => {
    const box = boxOf('The mixtrue was cooled.');
    await vi.waitFor(() => { expect(rightClick(box, 'mixtrue')).toBe(true); }, { timeout: 20000, interval: 50 });
    typeFirst(box, 'Then ');
    pick('mixture');
    expect(box.textContent).toBe('Then The mixture was cooled.');
    box.textContent = 'The mixtrue was cooled.';
    rightClick(box, 'mixtrue');
    box.textContent = 'Water was cooled.';
    pick('mixture');
    expect(box.textContent).toBe('Water was cooled.');
  });
});
vi.setConfig({ testTimeout: 30000 });
