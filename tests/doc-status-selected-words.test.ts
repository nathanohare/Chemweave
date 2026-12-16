// @vitest-environment jsdom
// The status bar's word count with text selected in a document: "2 of 5 words", as Word's status
// bar shows it (feedback issue #6), for a selection in the body, a text box and a table cell, and back to the
// document's words once nothing is selected.
import { describe, it, expect } from 'vitest';
import { docMode, press } from './doc-mode-harness';
import { objectRun } from '../src/document/document';
import { countDocument } from '../src/document/word-count';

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

  it('counts a selection in a text box or a table cell out of all the document\'s words, never more than all of them', async () => {
    const { dm, f } = await docMode({
      runs: [{ text: 'Body text ' }, objectRun(1, {}), objectRun(2, {})],
      paras: [{}],
      objects: {
        1: { kind: 'textbox', runs: [{ text: 'Box words go here' }], w: 200 },
        2: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'Benzoic acid' }] }, { runs: [{ text: 'Methanol' }] }]], head: 0 } },
      } as never,
    });
    const update = () => (dm as unknown as { updateStatus(): void }).updateStatus();
    // body 2 + text box 4 + table cells 3
    expect(status()).toMatch(/·\s+9 words$/);
    const box = f.editBox(1)!;
    box.select(0, 17);
    update();
    expect(status()).toContain('4 of 9 words');
    f.endBox();
    const cell = f.editCell(2, 0, 0)!;
    cell.select(0, 12);
    update();
    expect(status()).toContain('2 of 9 words');
  }, 60000);

  it('shows the document\'s words alone for a figure picked', async () => {
    const { dm, f } = await docMode({
      runs: [{ text: 'See ' }, objectRun(1, {}), { text: ' here' }],
      paras: [{}],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'Note' }], w: 100 } } as never,
    });
    f.ed.select(4, 5);
    (dm as unknown as { updateStatus(): void }).updateStatus();
    expect(status()).toMatch(/·\s+3 words$/);
  }, 60000);

  it('counts a figure between two words as parting them, in the status bar and Review ▸ Word Count alike', async () => {
    const { f } = await docMode({ runs: [{ text: 'ab' }, objectRun(1, {}), { text: 'cd' }], paras: [{}], objects: { 1: { kind: 'textbox', runs: [], w: 100 } } as never });
    expect(countDocument(f.t, false).words).toBe(2);
    f.ed.select(0, 5);
    expect(status()).toContain('2 of 2 words');
  }, 60000);

  it('counts a long selection once the selecting stops, not on every move', async () => {
    const { f } = await docMode({ runs: [{ text: 'word '.repeat(6000) }], paras: [{}] });
    await new Promise((r) => setTimeout(r, 400));
    f.ed.select(0, 25000);
    // (meanwhile the document's words alone: nothing counted yet)
    expect(status()).toMatch(/·\s+6,000 words$/);
    await new Promise((r) => setTimeout(r, 300));
    expect(status()).toContain('5,000 of 6,000 words');
  }, 60000);

  it('Review ▸ Word Count counts a selection in a text box, run from the ribbon or a shortcut', async () => {
    const { dm, f } = await docMode({
      runs: [{ text: 'Body text here ' }, objectRun(1, {})],
      paras: [{}],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'Box words go here' }], w: 200 } } as never,
    });
    f.editBox(1)!.select(0, 9);
    dm.run('word-count');
    const box = document.querySelector('.word-count')!;
    expect(box.textContent).toContain('Word Count (selection)');
    expect(box.querySelector('.wc-table')!.textContent).toMatch(/Words\s*2/);
  }, 60000);
});
