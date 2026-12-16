// @vitest-environment jsdom
// The status bar's word count with text selected in a document: "2 of 5 words", as Word's status
// bar shows it (feedback issue #6), for a selection in the body and in a text box, and back to the
// document's words once nothing is selected.
import { describe, it, expect } from 'vitest';
import { docMode, press } from './doc-mode-harness';
import { objectRun } from '../src/document/document';

const status = () => document.querySelector('#doc-status')!.textContent ?? '';

describe('Selected words in the status bar', () => {
  it('shows the words selected out of the document\'s, and only the document\'s once the selection is gone', async () => {
    const { f, ta } = await docMode({ runs: [{ text: 'One two three four five' }], paras: [{}] });
    expect(status()).toContain('5 words');
    expect(status()).not.toContain(' of 5 words');
    // "One two" (7 characters) selected from the start
    press(ta, 'Home');
    for (let k = 0; k < 7; k++) press(ta, 'ArrowRight', { shiftKey: true });
    expect(f.ed.end - f.ed.start).toBe(7);
    expect(status()).toContain('2 of 5 words');
    // part of a word is a word, as Word counts it ("One two t")
    for (let k = 0; k < 2; k++) press(ta, 'ArrowRight', { shiftKey: true });
    expect(status()).toContain('3 of 5 words');
    // all of it: the same number as the document's
    f.ed.select(0, f.ed.t.runs.map((r) => r.text).join('').length);
    expect(status()).toContain('5 of 5 words');
    // nothing selected: the document's words alone
    press(ta, 'End');
    expect(status()).toMatch(/·\s+5 words$/);
  }, 60000);

  it('says "1 of 1 word" for a one-word document, and counts a selection of spaces as no words', async () => {
    const { f } = await docMode({ runs: [{ text: 'Aspirin   ' }], paras: [{}] });
    f.ed.select(0, 7);
    expect(status()).toContain('1 of 1 word');
    expect(status()).not.toContain('1 of 1 words');
    f.ed.select(7, 10);
    expect(status()).toContain('0 of 1 word');
  }, 60000);

  it('leaves out text tracked as deleted, as the document\'s count does', async () => {
    const { f } = await docMode({ runs: [{ text: 'Add ' }, { text: 'warm ', rev: 'del|Researcher|2026-01-01T00:00:00Z' }, { text: 'ethanol slowly' }], paras: [{}] });
    f.review = { mode: 'none' };
    f.ed.select(0, f.ed.t.runs.map((r) => r.text).join('').length);
    // (the document's words are counted again a moment after the view has changed)
    await new Promise((r) => setTimeout(r, 400));
    expect(status()).toContain('3 of 3 words');
  }, 60000);

  it('counts a selection in a text box out of the document\'s words', async () => {
    const { dm, f } = await docMode({
      runs: [{ text: 'Body text here ' }, objectRun(1, {})],
      paras: [{}],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'Box words go here' }], w: 200 } } as never,
    });
    const box = f.editBox(1)!;
    box.select(0, 9);
    (dm as unknown as { updateStatus(): void }).updateStatus();
    expect(status()).toContain('2 of 3 words');
  }, 60000);
});
