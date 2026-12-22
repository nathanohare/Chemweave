// @vitest-environment jsdom
//
// Document mode fixes from one batch of review findings, run in the document window.

import { describe, it, expect } from 'vitest';
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { searchDocument, type NavHit } from '../src/document/navigation';
import { textToTable } from '../src/document/table-convert';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import type { ParaStyle, TableData, TextRun } from '../src/model';

type Private = {
  startCell(id: number, r: number, c: number): boolean;
  goToHit(hit: NavHit): void;
  navDelete(para: number): void;
  nav: { el: HTMLElement };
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

describe('A heading of two lines (Shift+Enter) in the Navigation pane', () => {
  const H: ParaStyle = { style: 'Heading1' };
  const setup = () => docMode({ runs: [{ text: 'Intro\nText\nTwo\nlines\nBody\nEnd' }], paras: [H, {}, H, { ...H, soft: true }, {}, H] });
  it('is deleted whole', async () => {
    const { dm, f } = await setup();
    (dm as never as Private).navDelete(2);
    expect(f.ed.text).toBe('Intro\nText\nEnd');
  }, 60000);
  it('is one row, and headings dropped after it land under all of it', async () => {
    const { dm, f } = await setup();
    dm.run('nav-pane');
    const nav = (dm as never as Private).nav;
    (nav as unknown as { render(): void }).render();
    const rows = [...nav.el.querySelectorAll<HTMLElement>('.nav-item')];
    expect(rows.map((r) => r.querySelector('.nav-label')!.textContent)).toEqual(['Intro', 'Two lines', 'End']);
    rows[0].dispatchEvent(new Event('dragstart'));
    rows[1].classList.add('nav-drop-after');
    rows[1].dispatchEvent(new Event('drop'));
    expect(f.ed.text).toBe('Two\nlines\nBody\nIntro\nText\nEnd');
    expect(f.t.paras.map((p) => !!p.soft)).toEqual([false, true, false, false, false, false]);
  }, 60000);
});

describe('What Convert Text to Table and a section\'s title keep in a Word file', () => {
  const again = async (t: DocText) => (await readDocx(await writeDocx(t, { measure: (s: string, size: number) => s.length * size * 0.5 } as never))).doc;
  it('has the cells\' lists, indents and alignment', async () => {
    const N = paraFromStyle(newDocument().styles.Normal, {});
    const t = { ...newDocument(), runs: [{ text: 'one\tx\ntwo\ty\nthree\tz' }], paras: [{ ...N, list: 'number' as const }, { ...N, indent: 24, align: 'center' as const }, { ...N, style: 'Caption', keepLines: true }] };
    const got = textToTable(t, 0, 2, { sep: 'tab', width: 400 });
    const doc = await again(got.t);
    const o = Object.values(doc.objects).find((x) => x.kind === 'table') as { table: TableData };
    expect(o.table.rows[0][0].paras?.[0]).toMatchObject({ list: 'number' });
    expect(o.table.rows[1][0]).toMatchObject({ align: 'center', paras: [{ indent: 24 }] });
    expect(o.table.rows[2][0].paras?.[0]).toMatchObject({ style: 'Caption', keepLines: true });
  }, 60000);
  it('has the title\'s second line, after a line break, with the section', async () => {
    const t = newDocument();
    const H: ParaStyle = { ...paraFromStyle(t.styles.Heading1, {}) };
    const doc = await again({ ...t, runs: [{ text: 'Intro\nChapter\ntitle\nBody' }], paras: [{}, { ...H, section: { kind: 'nextPage', page: t.page } }, { ...H, soft: true }, {}] });
    expect(doc.paras.map((p) => [!!p.section, !!p.soft])).toEqual([[false, false], [true, false], [false, true], [false, false]]);
  }, 60000);
});
