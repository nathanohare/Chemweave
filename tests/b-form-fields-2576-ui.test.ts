// @vitest-environment jsdom
//
// Form fields in text boxes, and beside deleted tables and open text boxes, in the document window (coordinators #2576).

import { describe, expect, it, vi } from 'vitest';

const win = vi.hoisted(() => ({ value: 'Researcher' }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_title: string, fields: { name: string; value?: string }[]) => ({ ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), value: win.value }),
}));

import { docMode, press } from './doc-mode-harness';
import { cellsWith } from './c-doc-sweep-2576-harness';
import type { TableData, TextRun } from '../src/model';
import type { DocFile } from '../src/document/doc-file';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { protection } from '../src/document/protect';
import { revText } from '../src/document/revisions';

const settle = () => new Promise((r) => setTimeout(r, 5));
const cut = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
const field = (name: string): DocObject => ({ kind: 'form', type: 'text', name }) as never;
const box = (y: number, ...runs: TextRun[]): DocObject => ({ kind: 'textbox', w: 150, h: 40, runs, paras: [{}], float: { x: 250, y, wrap: 'square' } }) as never;
const cellWith = (...runs: TextRun[]): DocObject => { const o = cellsWith(['Name', '']) as never as { table: TableData }; o.table.rows[0][1].runs = runs; return o as never; };
const forms = (t: Partial<DocText>): Partial<DocText> => ({ ...t, protect: protection('forms', '') });
const picked = (dm: unknown) => (dm as { indexes: { pickedForm(): number | null } }).indexes.pickedForm();
const value = (f: DocFile, id: number) => (f.t.objects[id] as never as { value?: string }).value;

/** Tab (Shift+Tab with `back`) `n` times, with the field each goes to. */
function tabs(dm: unknown, ta: HTMLTextAreaElement, n: number, back = false): (number | null)[] {
  return Array.from({ length: n }, () => { press(ta, 'Tab', { shiftKey: back }); return picked(dm); });
}

/** A click on the page at a place in the document. */
function clicker(dm: unknown): (x: number, y: number) => void {
  const v = (dm as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.scroller.setPointerCapture = () => {};
  v.scroller.releasePointerCapture = () => {};
  v.setZoom(1);
  return (x, y) => { const s = v.toScreen(x, y); v.scroller.dispatchEvent(new MouseEvent('pointerdown', { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true })); };
}

describe('Tab in a document protected for forms', () => {
  it('goes to the fields in text boxes too, in the order of the text', async () => {
    const { dm, f, ta } = await docMode(forms({ runs: [objectRun(4), { text: '\n' }, objectRun(1), { text: 'text\n' }, objectRun(5)], paras: [{}, {}, {}],
      objects: { 1: box(60, { text: 'Name ' }, objectRun(2), { text: ' ' }, objectRun(3)), 2: field('Name'), 3: field('Date'), 4: field('First'), 5: field('Last') } }));
    f.ed.setCaret(0);
    expect(tabs(dm, ta, 5)).toEqual([4, 2, 3, 5, 4]);
    expect(tabs(dm, ta, 4, true)).toEqual([5, 3, 2, 4]);
    // (and Enter fills one in)
    expect(tabs(dm, ta, 1)).toEqual([2]);
    press(ta, 'Enter');
    await settle();
    expect(value(f, 2)).toBe('Researcher');
    expect(picked(dm)).toBe(2);
  }, 60000);
  it('goes on from a cell of a deleted table, not from the start', async () => {
    const { dm, ta } = await docMode(forms({ runs: [{ text: 'Some words ' }, objectRun(4), { text: '\n' }, { ...objectRun(1), rev: cut }, { text: '\n' }, objectRun(5)], paras: [{}, {}, {}],
      objects: { 1: cellWith(objectRun(2)), 2: field('Gone'), 4: field('First'), 5: field('Last') } }));
    const go = () => (dm as never as { startCell(id: number, r: number, c: number): boolean }).startCell(1, 0, 0);
    expect(go()).toBe(true);
    expect(tabs(dm, ta, 1)).toEqual([5]);
    go();
    expect(tabs(dm, ta, 1, true)).toEqual([4]);
  }, 60000);
});

describe('a click on a form field while a text box is open', () => {
  it('fills it in at once, in the text, in a table and in a text box', async () => {
    const { dm, f } = await docMode(forms({ runs: [objectRun(4), objectRun(8), objectRun(6), { text: '\n' }, objectRun(1), { text: '\nend' }], paras: [{}, {}, {}],
      objects: { 1: cellWith(objectRun(2)), 2: field('Cell'), 4: field('Text'), 6: box(300, { text: 'Open' }), 8: box(400, objectRun(9)), 9: field('Box') } }));
    const click = clicker(dm), open = () => { (dm as never as { startBox(id: number): boolean }).startBox(6); expect(f.box?.id).toBe(6); };
    const lay = f.layout(), line = lay.text.lines[0], tb = lay.tables.get(1)!, at = lay.objects.find((o) => o.id === 8)!;
    const spots: [number, number, number][] = [[4, line.x + 4, line.y - 3], [2, tb.rows[0].x + tb.xs[1] + 8, tb.rows[0].y + tb.hs[0] / 2], [9, at.x + 12, at.y + 12]];
    for (const [id, x, y] of spots) {
      open();
      click(x, y);
      await settle();
      expect([id, value(f, id)]).toEqual([id, 'Researcher']);
    }
    // (nor is one under a filled box filled in, nor one in a deleted box)
    const hide = await docMode(forms({ runs: [{ ...objectRun(8), rev: cut }, objectRun(6), objectRun(7), objectRun(4), { text: '\nend' }], paras: [{}, {}],
      objects: { 4: field('Text'), 6: box(300, { text: 'Open' }), 7: { kind: 'textbox', w: 300, h: 60, runs: [{ text: 'Over' }], paras: [{}], fill: '#ffffff', float: { x: -10, y: -10, wrap: 'front' } } as never, 8: box(400, objectRun(9)), 9: field('Box') } }));
    const press2 = clicker(hide.dm), l2 = hide.f.layout(), line2 = l2.text.lines[0], gone = l2.objects.find((o) => o.id === 8);
    (hide.dm as never as { startBox(id: number): boolean }).startBox(6);
    press2(line2.x + 4, line2.y - 3);
    if (gone) press2(gone.x + 12, gone.y + 12);
    await settle();
    expect([value(hide.f, 4), value(hide.f, 9)]).toEqual([undefined, undefined]);
    // (a click in the open one itself leaves it open)
    open();
    const own = lay.objects.find((o) => o.id === 6)!;
    click(own.x + 20, own.y + 12);
    expect(f.box?.id).toBe(6);
  }, 60000);
});
