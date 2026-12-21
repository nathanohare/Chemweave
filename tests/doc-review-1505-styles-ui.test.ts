// @vitest-environment jsdom
//
// Document mode fixes from one batch of review findings, run in the document window.

import { describe, it, expect } from 'vitest';
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { searchDocument, type NavHit } from '../src/document/navigation';
import type { TextRun } from '../src/model';

type Private = {
  startCell(id: number, r: number, c: number): boolean;
  goToHit(hit: NavHit): void;
  panel: { change(kind: string, f: (t: DocText) => DocText): void; fields: Map<string, HTMLInputElement> };
};
const cellRuns = (t: DocText, id: number): TextRun[] => (t.objects[id] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[0][0].runs;

describe('Select Text with Similar Formatting in the document window', () => {
  it('selects the text like a word picked where the formatting changes, and Italic changes only that', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'plain ' }, { text: 'bold', bold: true }, { text: ' plain ' }, { text: 'more', bold: true }], paras: [{}] });
    f.ed.select(6, 10);
    dm.run('select-similar');
    dm.run('doc-italic');
    expect(f.t.runs.filter((r) => r.italic).map((r) => r.text)).toEqual(['bold', 'more']);
  }, 60000);
});

describe('Changing a style while a table cell is typed into', () => {
  it('changes the cell\'s text, typing goes on in it, and it is one step of Undo', async () => {
    const N = newDocument().styles.Normal;
    const look = runStyleOf(N);
    const table = { cols: [100], head: 0, rows: [[{ runs: [{ ...look, text: 'Yield' }] }]] };
    const { dm, f } = await docMode({ runs: [{ ...look, text: 'Body\n' }, objectRun(2, look)], paras: [{}, {}], objects: { 2: { kind: 'table', table } } as never });
    (dm as never as Private).startCell(2, 0, 0);
    const font = (dm as never as Private).panel.fields.get('s-font')!;
    font.value = 'Georgia';
    font.dispatchEvent(new Event('change', { bubbles: true }));
    expect(cellRuns(f.t, 2)[0]).toMatchObject({ text: 'Yield', font: 'Georgia' });
    f.textEd.type('!');
    expect(cellRuns(f.t, 2).map((r) => [r.text, r.font])).toEqual([['Yield!', 'Georgia']]);
    dm.run('undo');
    dm.run('undo');
    expect(cellRuns(f.t, 2)[0]).toMatchObject({ text: 'Yield', font: N.font });
    expect(f.t.styles.Normal.font).toBe(N.font);
  }, 60000);
});

describe('A result of the Navigation pane\'s search in a footnote', () => {
  it('opens the note with the word selected', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Body' }, objectRun(2, {})], paras: [{}], objects: { 2: { kind: 'note', runs: [{ text: 'dried over silica' }] } } as never });
    const [hit] = searchDocument(f.t, 'silica');
    (dm as never as Private).goToHit(hit);
    expect(f.box?.id).toBe(2);
    expect([f.textEd.start, f.textEd.end]).toEqual([11, 17]);
  }, 60000);
});
