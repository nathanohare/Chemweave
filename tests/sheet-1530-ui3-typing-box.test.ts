// @vitest-environment jsdom
//
// The rich text box a cell, a comment and the speaker notes are typed in: text dropped into it,
// and a look pressed before a word written with an input method.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { RichInput } from '../src/ui/rich-input';

type Point = (x: number, y: number) => Range | null;
const doc = document as unknown as { caretRangeFromPoint?: Point };

/** A box with the focus whose characters are 10 pixels wide, all on one line. */
function box(text: string): RichInput {
  const b = new RichInput();
  // (jsdom gives a contenteditable box the focus only with a tab stop)
  b.el.tabIndex = 0;
  document.body.append(b.el);
  b.setText(text);
  b.focus();
  expect(document.activeElement).toBe(b.el);
  doc.caretRangeFromPoint = (x) => {
    let n = Math.round(x / 10);
    for (const span of b.el.querySelectorAll('span')) {
      const t = span.firstChild as Text;
      if (n <= t.data.length) { const r = document.createRange(); r.setStart(t, n); return r; }
      n -= t.data.length;
    }
    return null;
  };
  return b;
}
const drop = (b: RichInput, text: string, at: number, init: MouseEventInit = {}) => {
  const e = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: at * 10, clientY: 5, ...init });
  Object.assign(e, { dataTransfer: { getData: () => text } });
  b.el.dispatchEvent(e);
  b.el.dispatchEvent(new Event('dragend'));
};
const drag = (b: RichInput, start: number, end: number) => { b.setSelectionRange(start, end); b.el.dispatchEvent(new Event('dragstart')); };

beforeEach(() => document.body.replaceChildren());
afterEach(() => { delete doc.caretRangeFromPoint; });

describe('text dropped into the box', () => {
  it('text dragged within it moves to where it is let go, with its look, in one step', () => {
    const b = box('alpha beta gamma');
    b.setSelectionRange(11, 16);
    b.toggle('bold');
    drag(b, 11, 16);
    drop(b, 'gamma', 0);
    expect(b.value).toBe('gammaalpha beta ');
    expect(b.runs).toEqual([{ text: 'gamma', bold: true }, { text: 'alpha beta ' }]);
    expect(b.step(false)).toBe(true);
    expect(b.value).toBe('alpha beta gamma');
    // further on: the place counts the text taken out before it
    drag(b, 0, 6);
    drop(b, 'alpha ', 11);
    expect(b.value).toBe('beta alpha gamma');
    // let go on itself: nothing changes
    drag(b, 0, 4);
    drop(b, 'beta', 2);
    expect(b.value).toBe('beta alpha gamma');
  });

  it('text dragged within it with Ctrl is copied', () => {
    const b = box('alpha beta');
    drag(b, 0, 5);
    drop(b, 'alpha', 10, { ctrlKey: true });
    expect(b.value).toBe('alpha betaalpha');
  });

  it('text from elsewhere goes in where it is dropped, and takes the place of nothing', () => {
    const b = box('alpha beta');
    b.setSelectionRange(0, 5);
    drop(b, 'x\r\ny', 6);
    expect(b.value).toBe('alpha x\nybeta');
    // over no text: at the caret, as before
    b.setText('ab');
    b.setSelectionRange(1, 1);
    drop(b, 'c', 99);
    expect(b.value).toBe('acb');
  });
});

describe('an input method', () => {
  /** What a browser sends while a word is composed: the text changes and the caret goes along it. */
  const compose = (b: RichInput, steps: string[], before = '') => {
    b.el.dispatchEvent(new Event('compositionstart'));
    let t = b.el.querySelector('span:last-of-type')?.firstChild as Text | null;
    if (!t) { t = document.createTextNode(''); b.el.prepend(t); }
    for (const s of steps) {
      t.data = before + s;
      const r = document.createRange();
      r.setStart(t, t.data.length);
      document.getSelection()!.removeAllRanges();
      document.getSelection()!.addRange(r);
      document.dispatchEvent(new Event('selectionchange'));
      b.el.dispatchEvent(new Event('input'));
    }
    b.el.dispatchEvent(new Event('compositionend'));
  };

  it('Bold pressed before a word is composed makes the word bold', () => {
    const b = box('yield ');
    b.toggle('bold');
    compose(b, ['し', 'しゅう', '収率'], 'yield ');
    expect(b.value).toBe('yield 収率');
    expect(b.runs).toEqual([{ text: 'yield ' }, { text: '収率', bold: true }]);
  });

  it('Bold pressed before a word that is given up is still there for the next', () => {
    const b = box('yield ');
    b.toggle('bold');
    compose(b, ['し', ''], 'yield ');
    expect(b.has('bold')).toBe(true);
    // moving the caret away drops it, as before
    b.setSelectionRange(0, 0);
    expect(b.has('bold')).toBe(false);
  });
});
