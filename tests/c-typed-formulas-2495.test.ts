// @vitest-environment jsdom
//
// Formulas formatted as they are typed in SI Project text, and what comes after them (coordinators #2495). What the browser's
// own editing does (Chromium, tried by hand) is made up here, as jsdom has none. No chemistry values are checked.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SiMode } from '../src/ui/si-mode';
import { setTypingPrefs } from '../src/text/typing';
import { changeSelected, formatTyped } from '../src/ui/si-spell';
import { SiRichBox, type SiRichHost } from '../src/ui/si-rich';
import { typingFormats } from '../src/text/chemtext';

const boxOf = (html: string): HTMLElement => {
  const box = document.createElement('div');
  box.className = 'si-rich';
  box.contentEditable = 'true';
  box.tabIndex = 0;
  box.innerHTML = html;
  document.body.append(box);
  return box;
};
const caret = (n: Node, i: number): void => { getSelection()!.collapse(n, i); };
const input = (box: HTMLElement, inputType: string): void => { box.dispatchEvent(new InputEvent('input', { inputType })); };
const at = (): [string | undefined, number] => { const s = getSelection()!; return [(s.anchorNode as Text).data, s.anchorOffset]; };
const command = document.execCommand;
beforeEach(() => {
  setTypingPrefs({ chemistry: true });
  // (the one command used here, as a browser does it in plain text; the others are refused)
  document.execCommand = (name: string, _ui?: boolean, html?: string): boolean => {
    if (name !== 'insertHTML') return false;
    const r = getSelection()!.getRangeAt(0);
    r.deleteContents();
    r.insertNode(document.createRange().createContextualFragment(html!));
    r.collapse(false);
    return true;
  };
});
afterEach(() => { document.execCommand = command; document.body.replaceChildren(); });

/** A box with "see PdCl2 " typed in it: its last text is the space. */
function typed(): { box: HTMLElement; line: Element; space: Text } {
  const box = boxOf('<div>see PdCl2\u00a0</div>');
  caret(box.firstChild!.firstChild!, 10);
  formatTyped(box, ' ');
  expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub>&nbsp;</div>');
  return { box, line: box.firstElementChild!, space: box.firstChild!.lastChild as Text };
}

describe('the space after a formula formatted as it was typed', () => {
  it('is an ordinary one before pasted italics', () => {
    const { box, line } = typed();
    line.append(document.createRange().createContextualFragment('<i>it</i>'));
    input(box, 'insertHTML');
    expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub> <i>it</i></div>');
  });
  it('is saved as an ordinary one before a line break', () => {
    for (const word of ['PdCl<sub>2</sub>', 'was']) {
      const box = new SiRichBox('', { label: (r) => r, changed: () => {}, flash: () => {} } as unknown as SiRichHost);
      box.el.innerHTML = `<div>a ${word}&nbsp;<br>5&nbsp;mL</div>`;
      expect(box.text.replace(/\u00a0/g, '~')).toMatch(/ \n5~mL$/);
    }
  });
  it('is a non-breaking one again once bold text after it is undone, as that would not show, and so is the first of two', () => {
    const { box, line } = typed();
    line.lastChild!.replaceWith(' ', document.createRange().createContextualFragment('<b>x</b>'));
    input(box, 'insertText');
    // (Chromium: another text for the space, and the caret before it)
    line.lastChild!.remove();
    line.lastChild!.replaceWith(' ');
    caret(line.querySelector('sub')!.firstChild!, 1);
    input(box, 'historyUndo');
    expect([box.innerHTML, at()]).toEqual(['<div>see PdCl<sub>2</sub>&nbsp;</div>', ['\u00a0', 1]]);
    // (put back by Redo with a space of the browser's own)
    line.lastChild!.replaceWith('\u00a0foo');
    input(box, 'historyRedo');
    expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub> foo</div>');
  });
  it('typed by the writer as a non-breaking one stays so', () => {
    const { box } = typed();
    const other = document.createElement('div');
    other.innerHTML = '5&nbsp;mL H<sub>2</sub>O<sub>2</sub>&nbsp;was';
    box.append(other);
    input(box, 'insertText');
    expect(other.innerHTML).toBe('5&nbsp;mL H<sub>2</sub>O<sub>2</sub>&nbsp;was');
  });
  it('is an ordinary one before bold text typed after it, which takes over its text', () => {
    const { box, line, space } = typed();
    // (Chromium: the text the space was in becomes the bold one, the space goes in a new one before it)
    space.before('\u00a0');
    const b = document.createElement('b');
    space.data = 'x';
    line.append(b);
    b.append(space);
    input(box, 'insertText');
    expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub> <b>x</b></div>');
  });
  it('has the caret after it once what was typed after it is undone', () => {
    const { box, space, line } = typed();
    space.data = '\u00a0x';
    input(box, 'insertText');
    expect(space.data).toBe(' x');
    space.data = ' ';
    // (where Chromium leaves it: what is typed next would be lowered)
    caret(line.querySelector('sub')!.firstChild!, 1);
    input(box, 'historyUndo');
    expect([space.data, at()]).toEqual(['\u00a0', ['\u00a0', 1]]);
  });
});

describe('the caret beside the space after a formatted formula', () => {
  it('stays after it when bold text is put after it, and a selection stays too', () => {
    const { box, line, space } = typed();
    line.append(document.createRange().createContextualFragment('<b>it</b>'));
    caret(space, 1);
    input(box, 'insertHTML');
    expect([space.data, at()]).toEqual([' ', [' ', 1]]);
    space.data = '\u00a0';
    const bold = line.querySelector('b')!.firstChild!;
    getSelection()!.setBaseAndExtent(bold, 2, space, 1);
    input(box, 'insertHTML');
    const s = getSelection()!;
    expect([space.data, s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset]).toEqual([' ', bold, 2, space, 1]);
  });
  it('and the space is an ordinary one at once before bold text that is there already', () => {
    const box = boxOf('<div>see PdCl2\u00a0<b>it</b></div>');
    caret(box.firstChild!.firstChild!, 10);
    formatTyped(box, ' ');
    expect(box.innerHTML).toBe('<div>see PdCl<sub>2</sub> <b>it</b></div>');
    expect(at()).toEqual([' ', 1]);
  });
});

describe('Undo and Redo in SI text', () => {
  it('Redo of a formatted formula puts the caret after it, not in its subscript', () => {
    const { box, line } = typed(), done = box.innerHTML;
    line.innerHTML = 'see PdCl2&nbsp;';
    input(box, 'historyUndo');
    expect(at()).toEqual(['see PdCl2\u00a0', 10]);
    line.innerHTML = done.slice(5, -6);
    caret(line.querySelector('sub')!.firstChild!, 1);
    input(box, 'historyRedo');
    expect(at()).toEqual(['\u00a0', 1]);
  });
  it('Undo of a change made twice puts the caret where it was at the second', () => {
    const box = boxOf('<div>H2O was</div>'), line = box.firstElementChild!;
    const change = (): void => { changeSelected(box, () => { line.innerHTML = 'H<sub>2</sub>O was'; return true; }); };
    for (const place of [3, 7]) {
      caret(line.firstChild!, place);
      change();
      line.innerHTML = 'H2O was';
      input(box, 'historyUndo');
      expect(at()).toEqual(['H2O was', place]);
    }
  });
  it('takes a selection given as a whole paragraph as one of its text', () => {
    const box = boxOf('<div>see </div><div>H2O</div><div>was</div>'), line = box.children[1];
    getSelection()!.selectAllChildren(line);
    changeSelected(box, () => { line.innerHTML = 'H<sub>2</sub>O'; return true; });
    line.innerHTML = 'H2O';
    input(box, 'historyUndo');
    const s = getSelection()!;
    expect([s.toString(), (s.anchorNode as Text).data]).toEqual(['H2O', 'H2O']);
    // (beside a mention and before a line break too)
    const other = boxOf('<div><span data-ref="1">1a</span>H2O<br>was</div>'), only = other.firstElementChild!;
    getSelection()!.setBaseAndExtent(only, 1, only, 2);
    changeSelected(other, () => { only.childNodes[1].replaceWith('HDO'); return true; });
    only.childNodes[1].replaceWith('H2O');
    caret(only.childNodes[1], 2);
    input(other, 'historyUndo');
    expect([getSelection()!.toString(), at()]).toEqual(['H2O', ['H2O', 0]]);
  });
});

describe('Formula Style and Raise Charge Digits in SI text', () => {
  const mode = (): object => { const m = Object.create(SiMode.prototype) as object; Object.defineProperty(m, 'host', { value: { flash: () => {} } }); return m; };
  const act = (name: 'formulaStyle' | 'raiseCharges'): void => { (mode() as Record<string, () => void>)[name](); };

  it('make the space beside it an ordinary one where the selection starts in the box itself', () => {
    const box = boxOf('PdCl2 was');
    (box.firstChild as Text).splitText(5);
    getSelection()!.setBaseAndExtent(box, 0, box, 1);
    // (Chromium makes the space beside what is put in a non-breaking one)
    const put = document.execCommand;
    document.execCommand = (...a) => { const did = put(...a); (box.lastChild as Text).data = '\u00a0was'; return did; };
    act('formulaStyle');
    expect(box.innerHTML).toBe('PdCl<sub>2</sub> was');
  });
  it('Formula Style leaves the caret after the formula, not in its subscript', () => {
    const box = boxOf('<div>in PdCl2 was</div>'), t = box.firstChild!.firstChild!;
    getSelection()!.setBaseAndExtent(t, 3, t, 8);
    // (Chromium leaves it in the subscript)
    const put = document.execCommand;
    document.execCommand = (...a) => { const did = put(...a), sub = box.querySelector('sub'); if (sub) caret(sub.firstChild!, 1); return did; };
    document.queryCommandState = () => true;
    const ran = vi.spyOn(document, 'execCommand');
    act('formulaStyle');
    expect(box.innerHTML).toBe('<div>in PdCl<sub>2</sub> was</div>');
    expect(ran.mock.calls.map((c) => c[0])).toEqual(['insertHTML', 'subscript']);
  });
  // the sulfate ion, SO₄²⁻, its count and charge lowered together
  it.each([
    ['SO<sub>4<b>2-</b></sub>', 'SO<sub>4</sub><sup><b>2</b></sup><sup><b>-</b></sup>'],
    ['SO<sub>4<b><i>2-</i></b></sub>', 'SO<sub>4</sub><sup><b><i>2</i></b></sup><sup><b><i>-</i></b></sup>'],
    // (a lowered run in a lowered one, as pasted text can have)
    ['SO<sub>4<span style="vertical-align: sub;">2-</span></sub>', 'SO<sub>4</sub><sup>2</sup><sup>-</sup>'],
    ['SO<sub>42-</sub>', 'SO<sub>4</sub><sup>2</sup><sup>-</sup>'],
  ])('Raise Charge Digits takes the charge out of the subscript, bold or not: %s', (html, want) => {
    const box = boxOf(`<div>${html}</div>`);
    getSelection()!.selectAllChildren(box.firstChild!);
    act('raiseCharges');
    expect(box.innerHTML.replace(/[−⁻]/g, '-')).toBe(`<div>${want}</div>`);
  });
});

it('a subscript at the end of an SI heading is as bold as the heading', () => {
  const s = document.createElement('style');
  s.textContent = readFileSync('src/app.css', 'utf8').split('\n').filter((l) => l.includes('.si-h1') && l.includes('font-weight') && l.endsWith('}')).join('\n');
  document.head.append(s);
  // (Chromium gives it the weight of plain text)
  const box = boxOf('<div class="si-h1">see CO<span style="vertical-align: sub; font-weight: 400;">2</span></div>');
  const rule = [...s.sheet!.cssRules].find((r) => box.querySelector('span')!.matches((r as CSSStyleRule).selectorText)) as CSSStyleRule | undefined;
  s.remove();
  expect([rule?.style.getPropertyValue('font-weight'), rule?.style.getPropertyPriority('font-weight')]).toEqual(['inherit', 'important']);
});

it('the d of a deuterated solvent typed in a raised note is left as its digits are', () => {
  const raised = (): { pos: 'sup'; italic: boolean } => ({ pos: 'sup', italic: false });
  for (const text of ['a in DMSO-d6 ', 'a in d6-DMSO ']) {
    expect([text, typingFormats(text, text.length - 1, raised, new Set())]).toEqual([text, []]);
    expect(typingFormats(text, text.length - 1, () => ({ pos: 'base', italic: false }), new Set()).some((e) => e.italic)).toBe(true);
  }
});
