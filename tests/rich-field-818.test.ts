// @vitest-environment jsdom
//
// RichField (Smart Scheme rows) (batch 818):
//   - Ctrl+Y after Ctrl+Z in the field puts the field's typing back, not the drawing's last undone step;
//   - bold (italic, underline) set for the next characters is forgotten when the field loses the
//     focus or Ctrl+Z is pressed, so it does not come back on the next click at the same place.

import { describe, expect, it } from 'vitest';
import { RichField } from '../src/ui/rich-field';
import type { TextPart } from '../src/chem/smart-scheme';

function make(parts: TextPart[], looks = false) {
  const got: TextPart[][] = [];
  const history: boolean[] = [];
  const f = new RichField(parts, { placeholder: 'Species', label: 'Species 1', chem: () => false, looks, done: (p) => got.push(p), history: (redo) => history.push(redo) });
  const other = document.createElement('input');
  document.body.replaceChildren(f.el, other);
  f.el.focus();
  return { f, got, history, other };
}
const input = (f: RichField, inputType: string, data?: string) =>
  f.el.dispatchEvent(new InputEvent('beforeinput', { inputType, data, cancelable: true, bubbles: true }));
const key = (f: RichField, k: string, o: KeyboardEventInit = {}) =>
  f.el.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, cancelable: true, bubbles: true, ...o }));

describe('Smart Scheme field: Redo', () => {
  it('Ctrl+Y puts back what Ctrl+Z took back in the field before the drawing’s Redo', () => {
    const { f, history } = make([{ text: 'A' }]);
    f.select(1);
    input(f, 'insertText', 'b');
    input(f, 'insertText', 'c');
    key(f, 'z');
    key(f, 'z');
    expect(f.text()).toBe('A');
    key(f, 'y');
    expect(f.text()).toBe('Ab');
    input(f, 'historyRedo');
    expect(f.text()).toBe('Abc');
    expect(history).toEqual([]);
    // nothing more of its own to redo: the drawing's turn
    key(f, 'y');
    expect(history).toEqual([]); // (typed and not finished: the drawing's Redo would lose it)
    key(f, 'z'); key(f, 'z');
    key(f, 'y', { shiftKey: false });
    expect(f.text()).toBe('Ab');
  });
  it('a new change after Ctrl+Z ends what Ctrl+Y can put back', () => {
    const { f, history } = make([{ text: '' }]);
    input(f, 'insertText', 'x');
    key(f, 'z');
    input(f, 'insertText', 'y');
    key(f, 'y');
    expect(f.text()).toBe('y');
    expect(history).toEqual([]);
  });
});

describe('Smart Scheme field: formatting for the next characters', () => {
  it('is forgotten when the field loses the focus', () => {
    const { f } = make([{ text: 'ab' }], true);
    f.select(2);
    key(f, 'b');
    expect(f.hasLook('bold')).toBe(true);
    // (the focus goes elsewhere, as to another window, the caret staying where it was; then back)
    f.el.blur();
    f.select(2);
    f.el.focus();
    f.select(2);
    expect(f.hasLook('bold')).toBe(false);
    input(f, 'insertText', 'c');
    expect(f.parts()).toEqual([{ text: 'abc' }]);
  });
  it('is forgotten by Ctrl+Z', () => {
    const { f } = make([{ text: 'ab' }], true);
    f.select(2);
    input(f, 'insertText', 'c');
    f.select(3);
    key(f, 'b');
    key(f, 'z');
    f.select(2);
    input(f, 'insertText', 'd');
    expect(f.parts()).toEqual([{ text: 'abd' }]);
  });
});
