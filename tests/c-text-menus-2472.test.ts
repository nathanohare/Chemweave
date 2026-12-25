// @vitest-environment jsdom
//
// The right-click menus of text on the Canvas and in SI Projects, and the text after a Fix. No chemistry values are checked.
// What the browser's own editing does (Chromium, tried by hand) is made up here, as jsdom has none.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as clipboard from '../src/io/clipboard';
import { Speller } from '../src/text/spelling';
import * as spelling from '../src/text/spelling';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { formulaStyleRange } from '../src/ui/si-formula';
import { SiMode } from '../src/ui/si-mode';
import { setTypingPrefs } from '../src/text/typing';
import { checkSpelling, formatTyped, spellingMenu } from '../src/ui/si-spell';

vi.mock('../src/io/clipboard', async (real) => ({ ...await real<typeof clipboard>(), pasteLacksText: () => true, nativeText: vi.fn() }));
vi.mock('../src/text/spelling', async (real) => ({ ...await real<typeof spelling>(), loadSpeller: vi.fn() }));

const wait = (ms = 5): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
/** The rules of the app's style sheet that hold these words. */
const css = (words: string): string => readFileSync('src/app.css', 'utf8').split('\n').filter((l) => l.includes(words) && l.endsWith('}')).join('\n');
const style = (words: string): void => { const s = document.createElement('style'); s.textContent = css(words); document.head.append(s); };
beforeAll(() => {
  Object.assign(globalThis, { CSS: { highlights: new Map() }, Highlight: class extends Set<Range> {} });
  vi.mocked(spelling.loadSpeller).mockResolvedValue(new Speller({ english: 'the\nwas\nmixture\nstirred\nwith', chemistry: '', lab: '' }));
});
afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); });

describe('The right-click menu of text on the Canvas', () => {
  const caption = (text = 'H2O and NH3', caret = 5): { ed: CaptionEditor; field: HTMLTextAreaElement; open: (x?: number) => void } => {
    const host = document.createElement('div');
    document.body.append(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text }] }, {}, () => {}, 0);
    ed.ed.setCaret(caret);
    return { ed, field: host.querySelector('textarea')!, open: (x = 47.5) => ed.contextMenu({ x, y: -3 }, 0, 0) };
  };
  const items = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.text-menu button')];
  const key = (k: string, more: KeyboardEventInit = {}): KeyboardEvent => { const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }); document.activeElement!.dispatchEvent(e); return e; };
  const move = (to: Element, x: number): void => { to.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: 0 })); };

  it('closes when a paste read from the Windows clipboard comes in', async () => {
    const { ed, field, open } = caption();
    let give: (t: string) => void = () => {};
    vi.mocked(clipboard.nativeText).mockReturnValue(new Promise((r) => { give = r; }));
    const e = new Event('paste', { cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => '' } });
    field.dispatchEvent(e);
    open();
    expect(items().length).toBeGreaterThan(0);
    give('CCO');
    await wait();
    expect([items().length, ed.ed.text]).toEqual([0, 'H2O aCCOnd NH3']);
  });
  it('does not open while an input method writes, and closes when it goes on', () => {
    const { ed, field, open } = caption();
    field.dispatchEvent(new CompositionEvent('compositionstart'));
    open();
    expect(items()).toEqual([]);
    field.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
    for (const type of ['compositionupdate', 'compositionend']) {
      open();
      expect(items().length).toBeGreaterThan(0);
      field.dispatchEvent(new CompositionEvent(type, { data: '' }));
      expect([type, items().length]).toEqual([type, 0]);
      field.dispatchEvent(new CompositionEvent('compositionend', { data: '' }));
    }
    expect(ed.isOpen).toBe(true);
  });
  it('is named by the text it is for, so a screen reader follows the arrow keys', () => {
    const { field, open } = caption();
    open();
    expect(field.getAttribute('aria-controls')).toBe(document.querySelector('.text-menu')!.id);
    expect(field.getAttribute('aria-controls')).toBeTruthy();
    key('Escape');
    expect(field.hasAttribute('aria-controls')).toBe(false);
  });
  it('leaves Shift+Enter to the text', () => {
    const { ed, open } = caption();
    open();
    key('ArrowDown');
    key('Enter', { shiftKey: true });
    expect(ed.ed.t.runs.map((r) => r.text).join('|')).not.toMatch(/\|3/);
    expect([ed.ed.text, items().length]).toEqual(['H2O a\nnd NH3', 0]);
  });
  it('stays open, and the text too, at a click on an item that does nothing', () => {
    style('.text-menu button');
    const menu = document.createElement('div');
    menu.className = 'text-menu';
    menu.innerHTML = '<button disabled>No suggestions</button><button>Ignore</button>';
    document.body.append(menu);
    // (the browser gives a press on it to the menu behind it, which keeps the keys in the text)
    expect([...menu.children].map((b) => getComputedStyle(b).pointerEvents === 'none')).toEqual([true, false]);
  });
  it('gives the keys back to the text when a box of the text bar had them', () => {
    const { ed, field, open } = caption();
    const box = document.querySelector<HTMLElement>('.caption-bar :is(input, select, button)')!;
    box.focus();
    expect(document.activeElement).toBe(box);
    open();
    expect([document.activeElement, ed.isOpen]).toEqual([field, true]);
  });
  it('marks one item, the one the pointer or the arrow keys came to last', () => {
    const { field, open } = caption();
    open();
    const menu = document.querySelector('.text-menu')!, [a, b] = items();
    const marked = (): unknown[] => [items().findIndex((i) => i.classList.contains('at')), menu.classList.contains('by-keys'), field.getAttribute('aria-activedescendant')];
    move(a, 9);
    expect(marked()).toEqual([-1, false, null]);
    key('ArrowDown');
    expect(marked()).toEqual([1, true, b.id]);
    // (the browser says that the pointer moved, where it was, when the menu scrolls)
    move(b, 9);
    expect(marked()).toEqual([1, true, b.id]);
    move(b, 12);
    expect(marked()).toEqual([-1, false, null]);
  });
});

describe('SI Project text', () => {
  /** The space after what is put in becomes a non-breaking one, as Chromium makes it. */
  beforeEach(() => {
    Range.prototype.getClientRects = () => [{ left: 0, right: 10, top: 0, bottom: 10 }] as unknown as DOMRectList;
    document.queryCommandState = () => false;
    document.execCommand = ((command: string, _ui: boolean, value: string) => {
      const r = getSelection()!.getRangeAt(0);
      if (command !== 'insertHTML' && command !== 'insertText') return true;
      r.deleteContents();
      const put = command === 'insertText' ? document.createDocumentFragment() : document.createRange().createContextualFragment(value);
      if (command === 'insertText') put.append(value);
      const last = put.lastChild!;
      r.insertNode(put);
      const next = last.nextSibling as Text | null;
      if (next?.data?.startsWith(' ')) next.replaceData(0, 1, '\u00a0');
      return true;
    }) as typeof document.execCommand;
  });
  const boxOf = (html: string): HTMLElement => {
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.contentEditable = 'true';
    box.tabIndex = 0;
    box.innerHTML = html;
    document.body.append(box);
    return box;
  };
  const menu = (box: HTMLElement): HTMLButtonElement[] => {
    spellingMenu(box, new MouseEvent('contextmenu', { clientX: 5, clientY: 5, cancelable: true }));
    return [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')];
  };
  const caret = (node: Node, at: number): void => { const s = getSelection()!; s.removeAllRanges(); const r = document.createRange(); r.setStart(node, at); r.collapse(true); s.addRange(r); };
  const loaded = async (box: HTMLElement): Promise<void> => { checkSpelling(box); await wait(); };

  it('is not changed by a Fix from a menu opened before the formula was edited, and typing closes the menu', () => {
    const box = boxOf('<div>H2O was</div>'), t = box.firstChild!.firstChild as Text;
    const fix = menu(box).find((b) => b.textContent!.startsWith('Fix:'))!;
    t.insertData(0, 'C');
    fix.click();
    expect(box.innerHTML).toBe('<div>CH2O was</div>');
    menu(box);
    expect(document.querySelectorAll('.popup-menu')).toHaveLength(1);
    box.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
    expect(document.querySelectorAll('.popup-menu')).toHaveLength(0);
  });
  it('is not changed by a suggestion when letters were typed on to the word', async () => {
    for (const [typed, html] of [['', 'the mixture was'], ['s', 'the mixtrues was']]) {
      const box = boxOf('<div>the mixtrue was</div>');
      await loaded(box);
      const word = menu(box).find((b) => b.textContent === 'mixture')!;
      (box.firstChild!.firstChild as Text).insertData(11, typed);
      word.click();
      expect(box.innerHTML).toBe(`<div>${html}</div>`);
      box.remove();
    }
  });
  it('keeps the wavy line of a word while its menu is open', async () => {
    const box = boxOf('<div>the mixtrue</div>');
    const lines = (): string[] => [...(CSS.highlights.get('si-misspelled') as unknown as Set<Range> | undefined) ?? []].map((r) => r.toString());
    box.focus();
    caret(box.firstChild!.firstChild!, 11);
    await loaded(box);
    // (being typed: no line)
    expect(lines()).toEqual([]);
    menu(box);
    // (the box checks its text again when the menu takes the keys)
    expect(document.activeElement).not.toBe(box);
    caret(box.firstChild!.firstChild!, 11);
    checkSpelling(box);
    await wait();
    expect(lines()).toEqual(['mixtrue']);
  });
  /** The browser's Undo or Redo: the text as it was, the characters that were changed selected, and Redo's spaces its own again. */
  const history = (box: HTMLElement, inputType: 'historyUndo' | 'historyRedo', html: string, picked: string): void => {
    box.innerHTML = html;
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const i = n.data.indexOf(picked);
      if (i >= 0) { getSelection()!.setBaseAndExtent(n, i, n, i + picked.length); break; }
    }
    box.dispatchEvent(new InputEvent('input', { inputType }));
  };
  const at = (): [string, number, boolean] => { const s = getSelection()!; return [(s.anchorNode as Text).data, s.anchorOffset, s.isCollapsed]; };
  /** An item of the menu run with the caret here (jsdom puts it at the start of a box that gets the keys; a browser leaves it). */
  const run = (box: HTMLElement, name: string, place: () => void): void => {
    const b = menu(box).find((x) => x.textContent!.startsWith(name))!;
    place();
    b.click();
  };

  it('has the same spaces beside a formula or a word after a change, and after Redo', async () => {
    const box = boxOf('<div>a 1.2mmol was</div>');
    run(box, 'Fix:', () => caret(box.firstChild!.firstChild!, 4));
    expect(box.textContent).toBe('a 1.2 mmol was');
    const fixed = box.innerHTML;
    history(box, 'historyUndo', '<div>a 1.2mmol was</div>', '2mmol');
    history(box, 'historyRedo', fixed.replace(' was', '&nbsp;was'), 'mmol');
    expect(box.textContent).toBe('a 1.2 mmol was');
    const word = boxOf('<div>the <b>mix</b>true was</div>');
    await loaded(word);
    run(word, 'mixture', () => caret(word.querySelector('b')!.firstChild!, 1));
    expect(word.textContent).toBe('the mixture was');
  });
  it('has an ordinary space after a formula formatted as it was typed', () => {
    setTypingPrefs({ chemistry: true });
    const box = boxOf('<div>see PdCl2\u00a0</div>');
    caret(box.firstChild!.firstChild!, 10);
    formatTyped(box, ' ');
    expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub>&nbsp;</div>');
    const rest = box.firstChild!.lastChild as Text;
    rest.appendData('h');
    box.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'h' }));
    expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub> h</div>');
  });
  it('has the caret back where it was at each Undo of a Fix, a suggestion or formatting as typed', async () => {
    const box = boxOf('<div>the</div><div>H2O was</div>'), was = box.innerHTML;
    run(box, 'Fix:', () => caret(box.lastChild!.firstChild!, 6));
    const fixed = box.innerHTML;
    expect(fixed).not.toBe(was);
    for (let i = 0; i < 2; i++) {
      history(box, 'historyUndo', was, '2');
      expect(at()).toEqual(['H2O was', 6, true]);
      history(box, 'historyRedo', fixed, '2');
      // (and Redo has it after the formula, as the Fix does)
      expect(at()).toEqual(['O was', 1, true]);
    }
    // (the Undo of something else that ends in the same text leaves the caret where the browser puts it)
    box.innerHTML = `${was}<div>x</div>`;
    box.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'x' }));
    history(box, 'historyUndo', was, 'was');
    expect(at()).toEqual(['H2O was', 4, false]);

    const word = boxOf('<div>the mixtrue was</div>');
    await loaded(word);
    run(word, 'mixture', () => caret(word.firstChild!.firstChild!, 7));
    history(word, 'historyUndo', '<div>the mixtrue was</div>', 'mixtrue');
    expect(at()).toEqual(['the mixtrue was', 7, true]);

    setTypingPrefs({ chemistry: true });
    const typed = boxOf('<div>see PdCl2,</div>');
    caret(typed.firstChild!.firstChild!, 10);
    formatTyped(typed, ',');
    history(typed, 'historyUndo', '<div>see PdCl2,</div>', '2');
    expect(at()).toEqual(['see PdCl2,', 10, true]);
  });
  it('has the caret in the text at each Undo of Fix All, one for each paragraph', () => {
    const box = boxOf('<div>a H2O b</div><div>in PdCl2 and</div>'), was = box.innerHTML;
    run(box, 'Fix All', () => caret(box.firstChild!.firstChild!, 7));
    const all = box.innerHTML, first = all.replace('PdCl<sub>2</sub>', 'PdCl2');
    expect(first).not.toBe(all);
    history(box, 'historyUndo', first, '2 and');
    expect(at()[2]).toBe(true);
    history(box, 'historyUndo', was, '2');
    expect(at()).toEqual(['a H2O b', 7, true]);
  });
  it('has no Fix for a formula in a raised note or a lowered label', () => {
    for (const html of ['x <sup>a PdCl2 was</sup>', 'x <span style="vertical-align: super;">a PdCl2</span>', 'x <sub>PdCl2</sub>', '<sup>a DMSO-d6</sup>']) {
      const box = boxOf(`<div>${html}</div>`);
      expect([html, menu(box).filter((b) => b.textContent!.startsWith('Fix')).length]).toEqual([html, 0]);
      box.remove();
    }
    // (a range of numbers beside one, and a formula with only its digit raised, still have theirs)
    for (const html of ['at 3-5 °C', 'H<sup>2</sup>O was']) expect([html, menu(boxOf(`<div>${html}</div>`)).filter((b) => b.textContent!.startsWith('Fix')).length]).toEqual([html, 1]);
  });
  it('keeps a subscript that the browser wrote as a style when Formula Style or Raise Charge Digits is given to it', () => {
    const d = document.createElement('div');
    d.innerHTML = 'PdCl<span style="vertical-align: sub;">2</span>';
    const r = document.createRange();
    r.selectNodeContents(d);
    expect([formulaStyleRange(r), d.innerHTML]).toEqual([false, 'PdCl<span style="vertical-align: sub;">2</span>']);
    // the sulfate ion, SO₄²⁻, its count lowered already
    const box = boxOf('<div>SO<span style="vertical-align: sub;">42-</span></div>'), put: string[] = [];
    getSelection()!.selectAllChildren(box.firstChild!);
    const raise = (SiMode.prototype as unknown as { raiseCharges(this: object): void }).raiseCharges;
    raise.call(Object.assign(Object.create(SiMode.prototype) as object, { host: { flash: () => {} }, putBack: (_r: Range, copy: HTMLElement) => { put.push(copy.innerHTML); } }));
    // (the charge comes out of the lowered run, not into it)
    expect(put[0]).toMatch(/^SO<span style="vertical-align: sub;">4<\/span><sup>2<\/sup>/);
  });
  it('shows a subscript that the browser wrote as a style in the size of a subscript', () => {
    style('.si-rich span:is(');
    // (the browser gives it the size of the line)
    const box = boxOf('<div>PdCl<span style="vertical-align: sub; font-size: 16px;">2</span> <span style="font-size: 16px;">was</span></div>');
    const rule = [...document.styleSheets].flatMap((s) => [...s.cssRules])[0] as CSSStyleRule;
    expect([...box.querySelectorAll('span')].map((s) => s.matches(rule.selectorText))).toEqual([true, false]);
    // (jsdom doesn't weigh !important against the element's own style, which it has to win over)
    expect([rule.style.getPropertyValue('font-size'), rule.style.getPropertyPriority('font-size')]).toEqual(['smaller', 'important']);
  });
});
