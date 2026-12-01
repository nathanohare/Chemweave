// @vitest-environment jsdom
// Delete in the right-click menu (and the Delete command run any other way) while a table cell,
// text box, footnote or header is typed into: it deletes in that text, not in the body, and the
// box stays open for typing.
import { describe, it, expect } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, paraFromStyle, runStyleOf, newDocument, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

type Private = { startCell(id: number, r: number, c: number): boolean; startBox(id: number): boolean; startHf(page: number, kind: string): boolean };

describe('Delete while a box is typed into', () => {
  for (const [what, o] of [
    ['a text box', { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 }],
    ['a footnote', { kind: 'note', runs: [{ text: 'Box' }] }],
  ] as const) {
    it(`in ${what}: deletes the box's selected text and leaves the body alone`, async () => {
      const { dm, f } = await docMode({ runs: [{ text: 'See this. ' }], paras: [{}], objects: { 1: o } as never });
      f.ed.update({ ...f.t, runs: [...f.t.runs, objectRun(1, {})] }, 'Insert');
      const body = rt.plainText(f.t.runs);
      const text = () => rt.plainText((f.t.objects[1] as { runs: never }).runs);
      (dm as never as Private).startBox(1);
      f.textEd.select(0, 2);
      expect(dm.run('delete')).toBe(true);
      expect(f.box).toBeTruthy();
      expect(text()).toBe("x");
      expect(rt.plainText(f.t.runs)).toBe(body);
      // and one Undo brings the box's text back
      dm.run('undo');
      expect(text()).toBe('Box');
      expect(rt.plainText(f.t.runs)).toBe(body);
    }, 60000);
  }

  it('in a text box with nothing selected: deletes the character after the cursor', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'See this. ' }], paras: [{}], objects: { 1: { kind: 'textbox', runs: [{ text: 'Box' }], w: 100 } } as never });
    f.ed.update({ ...f.t, runs: [...f.t.runs, objectRun(1, {})] }, 'Insert');
    const body = rt.plainText(f.t.runs);
    (dm as never as Private).startBox(1);
    f.textEd.select(1, 1);
    dm.run('delete');
    expect(f.box).toBeTruthy();
    expect(rt.plainText((f.t.objects[1] as { runs: never }).runs)).toBe('Bx');
    expect(rt.plainText(f.t.runs)).toBe(body);
  }, 60000);

  it('in a table cell: deletes in the cell and keeps it open', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Table 1. ' }], paras: [{}], objects: { 2: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }]], head: 1 } } } as never });
    f.ed.update({ ...f.t, runs: [...f.t.runs, objectRun(2, {})] }, 'Insert table');
    const body = rt.plainText(f.t.runs);
    (dm as never as Private).startCell(2, 0, 1);
    f.textEd.select(0, 1);
    dm.run('delete');
    expect(f.box).toBeTruthy();
    const cell = () => rt.plainText((f.t.objects[2] as { table: { rows: { runs: never }[][] } }).table.rows[0][1].runs);
    expect(cell()).toBe('ield');
    expect(rt.plainText(f.t.runs)).toBe(body);
    // and one Undo brings the cell's text back
    dm.run('undo');
    expect(cell()).toBe('Yield');
    expect(rt.plainText(f.t.runs)).toBe(body);
  }, 60000);

  it('in a header: deletes in the header and leaves the body alone', async () => {
    const d = newDocument();
    const s = d.styles.Normal;
    const runs = [{ ...runStyleOf(s), text: 'Body text' }];
    const { dm, f } = await docMode({ runs, paras: [paraFromStyle(s, {})], hf: { ...d.hf, header: ['Head', '', ''] } });
    (dm as never as Private).startHf(0, 'header');
    expect(f.box?.hf).toBeTruthy();
    f.textEd.select(0, 2);
    dm.run('delete');
    expect(f.box?.hf).toBeTruthy();
    // (a header is written back to the document when it is closed)
    expect(f.textEd.text).toMatch(/^ad\t/);
    (dm as never as { closeHf(): void }).closeHf();
    expect(f.t.hf.header[0]).toBe('ad');
    expect(rt.plainText(f.t.runs)).toBe('Body text');
  }, 60000);
});

// The other text formatting commands (from the ribbon, the right-click menu or Search) while a
// text box is typed into: they change the box's text, not the body's selection, and the box stays open.
describe('Text formatting while a text box is typed into', () => {
  const open = async (boxRuns: object[]) => {
    const { dm, f } = await docMode({ runs: [{ text: 'See this. ' }], paras: [{}], objects: { 1: { kind: 'textbox', runs: boxRuns, w: 100 } } as never });
    f.ed.update({ ...f.t, runs: [...f.t.runs, objectRun(1, {})] }, 'Insert');
    // the body's own selection, which the command must leave alone
    f.ed.select(0, 3);
    const body = f.t.runs;
    (dm as never as Private).startBox(1);
    f.textEd.select(0, 3);
    const box = () => (f.t.objects[1] as { runs: TextRun[] }).runs;
    return { dm, f, body, box };
  };

  for (const [cmd, key] of [['doc-strike', 'strike'], ['doc-small-caps', 'smallCaps'], ['doc-all-caps', 'allCaps']] as const) {
    it(`${cmd} formats the box's text and leaves the body alone`, async () => {
      const { dm, f, body, box } = await open([{ text: 'Box' }]);
      dm.run(cmd);
      expect(f.box).toBeTruthy();
      expect(rt.commonStyle(box(), 0, 3)[key]).toBe(true);
      expect(f.t.runs).toEqual(body);
    }, 60000);
  }

  it('Change Case ▸ UPPERCASE changes the box\'s text and leaves the body alone', async () => {
    const { dm, f, body, box } = await open([{ text: 'Box' }]);
    dm.run('case-upper');
    expect(f.box).toBeTruthy();
    expect(rt.plainText(box() as never)).toBe('BOX');
    expect(f.t.runs).toEqual(body);
  }, 60000);

  it.each(['clear-formatting', 'clear-char-formatting'])('%s clears nested character formatting in one undo step', async (cmd) => {
    // (a formula stays a formula, and a link keeps its link look, as Clear All Formatting does in the body)
    const style = { bold: true, font: 'Georgia', size: 24, spacing: 2, formula: true };
    const link = { link: 'https://example.com', color: '#0563c1', underline: true };
    const { dm, f, body, box } = await open([{ text: 'Box', ...style }, { text: 'Go', ...link, bold: true, size: 20 }]);
    f.textEd.select(0, 5);
    expect(rt.commonStyle(box(), 0, 3)).toMatchObject(style);
    dm.run(cmd);
    expect(f.box).toBeTruthy();
    expect(box()).toEqual([{ text: 'Box', formula: true }, { text: 'Go', ...link }]);
    expect(f.t.runs).toEqual(body);
    dm.run('undo');
    expect(rt.commonStyle(box(), 0, 3)).toMatchObject(style);
  }, 60000);
});
