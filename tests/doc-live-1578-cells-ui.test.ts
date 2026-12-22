// @vitest-environment jsdom
// Working in the cells of a table in a document, with the mouse and the keys: finding, spelling,
// inserting, blocks of cells, column borders, Undo, and a header opened with a double-click.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode, press, type } from './doc-mode-harness';
import type { DocumentMode } from '../src/ui/doc-mode';
import type { DocFile } from '../src/document/doc-file';
import type { DocText } from '../src/document/document';
import type { TableCell, TableData, TextRun } from '../src/model';

// the windows asked with: answered by the test
const answers: { ask: Record<string, string> | null; math: { tex: string; display: boolean } | null } = { ask: null, math: null };
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async (_t: string, fields: { name: string; value: string }[]) => (answers.ask ? { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...answers.ask } : null) }));
vi.mock('../src/ui/equation-dialog', async (orig) => ({ ...(await orig<object>()), askEquation: async () => answers.math }));

afterEach(() => { answers.ask = null; answers.math = null; vi.restoreAllMocks(); });
const settle = () => new Promise((r) => setTimeout(r, 0));

const CH = '\ufffc';
const cellOf = (text: string, more: Partial<TableCell> = {}): TableCell => ({ runs: text ? [{ text }] : [], ...more });
const grid = (rows: (string | TableCell)[][], cols = rows[0].map(() => 100)): TableData => ({ cols, rows: rows.map((r) => r.map((c) => (typeof c === 'string' ? cellOf(c) : c))), head: 0, lines: 'grid' } as TableData);

/** A document: words, a table (object 1) in a paragraph of its own, more words. */
const doc = (table: TableData, before = 'before', after = 'after', more: Partial<DocText> = {}): Partial<DocText> => ({
  runs: [{ text: `${before}\n` }, { text: CH, obj: 1 }, { text: `\n${after}` }], paras: [{}, {}, {}], objects: { 1: { kind: 'table', table } }, ...more,
} as Partial<DocText>);

interface View { scroller: HTMLDivElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number }; overlay: () => Record<string, unknown> }
interface Shown { dm: DocumentMode; f: DocFile; ta: HTMLTextAreaElement; v: View; said: string[] }
/** The document in a window 1600 × 1200 pixels, at 100%. */
async function open(t: Partial<DocText>): Promise<Shown> {
  const said: string[] = [];
  const got = await docMode(t, { flash: (m: string) => { said.push(m); } });
  const v = (got.dm as unknown as { view: View }).view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.scroller.setPointerCapture = () => {};
  v.scroller.releasePointerCapture = () => {};
  v.setZoom(1);
  return { ...got, v, said };
}
const table = (f: DocFile, id = 1): TableData => (f.t.objects[id] as { table: TableData }).table;
const plain = (runs: readonly TextRun[]) => runs.map((r) => r.text).join('');
const words = (f: DocFile, id = 1): string[][] => table(f, id).rows.map((r) => r.map((c) => plain(c.runs)));
const body = (f: DocFile): string => plain(f.t.runs);

/** The mouse at a place in the document (points, from the first page's top left). */
function mouse(v: View, kind: string, x: number, y: number, more: MouseEventInit = {}): void {
  const s = v.toScreen(x, y);
  v.scroller.dispatchEvent(new MouseEvent(kind, { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true, ...more }));
}
const click = (v: View, x: number, y: number) => { mouse(v, 'pointerdown', x, y); mouse(v, 'pointerup', x, y); };
const drag = (v: View, a: [number, number], b: [number, number]) => {
  mouse(v, 'pointerdown', ...a);
  for (const k of [0.25, 0.5, 0.75, 1]) mouse(v, 'pointermove', a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
  mouse(v, 'pointerup', ...b);
};
/** The middle of a cell. */
const mid = (f: DocFile, r: number, c: number, id = 1): [number, number] => { const tb = f.layout().tables.get(id)!; return [tb.rows[r].x + (tb.xs[c] + tb.xs[c + 1]) / 2, tb.rows[r].y + tb.hs[r] / 2]; };
/** Click in a cell, the caret at the end of its text. */
const into = (s: Shown, r: number, c: number) => { click(s.v, ...mid(s.f, r, c)); s.f.box!.ed.setCaret(s.f.box!.ed.text.length); };
const block = (s: Shown, a: [number, number], b: [number, number]) => drag(s.v, mid(s.f, ...a), mid(s.f, ...b));
const undo = (s: Shown) => press(s.ta, 'z', { ctrlKey: true });
const redo = (s: Shown) => press(s.ta, 'y', { ctrlKey: true });

describe('a header opened with a double-click', () => {
  it('leaves the text\'s own caret where it was, with no word selected', async () => {
    const s = await open({ runs: [{ text: 'Words to keep in the body' }] });
    s.f.ed.setCaret(8);
    // (the top margin of a US Letter page: 72 pt)
    for (let i = 0; i < 2; i++) click(s.v, 110, 40);
    expect(s.f.ed.collapsed).toBe(true);
    mouse(s.v, 'dblclick', 110, 40);
    expect(s.f.box?.hf?.kind).toBe('header');
    press(s.ta, 'Escape');
    expect([s.f.box, s.f.ed.start, s.f.ed.end]).toEqual([null, 8, 8]);
    type(s.ta, 'zz');
    expect(body(s.f)).toBe('Words tozz keep in the body');
  }, 60000);

  it('keeps a selection the text had, and a double-click on a word still selects it', async () => {
    const s = await open({ runs: [{ text: 'Words to keep in the body' }] });
    s.f.ed.select(0, 5);
    for (let i = 0; i < 2; i++) click(s.v, 110, 40);
    mouse(s.v, 'dblclick', 110, 40);
    expect([s.f.ed.start, s.f.ed.end]).toEqual([0, 5]);
    press(s.ta, 'Escape');
    // (well away from the first clicks; the text's first line starts at the 1 inch margins)
    for (let i = 0; i < 2; i++) click(s.v, 127, 80);
    expect(body(s.f).slice(s.f.ed.start, s.f.ed.end)).toBe('keep');
  }, 60000);
});

describe('a header opened and closed with nothing typed', () => {
  it('does not mark the document changed', async () => {
    const s = await open({ runs: [{ text: 'Words' }] });
    const was = s.f.t, edits = s.f.edits;
    s.dm.run('header-edit');
    expect(s.f.box?.hf?.kind).toBe('header');
    expect(s.f.edits).toBe(edits);
    s.dm.run('hf-close');
    expect([s.f.box, s.f.edits]).toEqual([null, edits]);
    expect(s.f.t).toEqual(was);
  }, 60000);

  it('still marks it changed when something was typed', async () => {
    const s = await open({ runs: [{ text: 'Words' }] });
    const edits = s.f.edits;
    s.dm.run('footer-edit');
    type(s.ta, 'Draft');
    s.dm.run('hf-close');
    expect(s.f.edits).toBeGreaterThan(edits);
  }, 60000);
});

describe('inserting while typing in a table cell', () => {
  const start = async () => { const s = await open(doc(grid([['Date: ', 'b'], ['c', 'd']]))); into(s, 0, 0); return s; };

  it('puts a date in the cell, one step of Undo', async () => {
    const s = await start();
    answers.ask = { own: "'on' yyyy" };
    s.dm.run('insert-date');
    await settle();
    expect(words(s.f)[0][0]).toMatch(/^Date: on \d{4}$/);
    expect(body(s.f)).toBe(`before\n${CH}\nafter`);
    undo(s);
    expect(words(s.f)[0][0]).toBe('Date: ');
  }, 60000);

  it('puts a date that updates itself, and a document property, in the cell', async () => {
    const s = await start();
    answers.ask = { update: 'true' };
    s.dm.run('insert-date');
    await settle();
    answers.ask = { code: 'author' };
    s.dm.run('doc-property');
    await settle();
    const kinds = table(s.f).rows[0][0].runs.filter((r) => r.obj !== undefined).map((r) => s.f.t.objects[r.obj!]);
    expect(kinds).toMatchObject([{ kind: 'field', code: 'date' }, { kind: 'field', code: 'author' }]);
    expect(body(s.f)).toBe(`before\n${CH}\nafter`);
  }, 60000);

  it('puts an equation in the cell in one step of Undo, and changes it there', async () => {
    const s = await start();
    answers.math = { tex: 'E=mc^2', display: false };
    s.dm.run('insert-equation');
    await settle();
    const inCell = () => table(s.f).rows[0][0].runs.filter((r) => r.obj !== undefined).map((r) => s.f.t.objects[r.obj!]);
    expect(inCell()).toEqual([{ kind: 'math', tex: 'E=mc^2' }]);
    expect(body(s.f)).toBe(`before\n${CH}\nafter`);
    expect([s.f.box?.cell, s.f.box?.ed.focus]).toEqual([{ r: 0, c: 0 }, 7]);
    answers.math = { tex: 'F=ma', display: false };
    s.dm.run('edit-equation');
    await settle();
    expect(inCell()).toEqual([{ kind: 'math', tex: 'F=ma' }]);
    undo(s);
    expect(inCell()).toEqual([{ kind: 'math', tex: 'E=mc^2' }]);
    undo(s);
    expect(words(s.f)[0][0]).toBe('Date: ');
  }, 60000);

  it('centers an equation on a line of its own in the cell', async () => {
    const s = await start();
    answers.math = { tex: 'x', display: true };
    s.dm.run('insert-equation');
    await settle();
    expect(words(s.f)[0][0]).toBe(`Date: \n${CH}`);
    expect(table(s.f).rows[0][0].paras?.[1]?.align).toBe('center');
  }, 60000);

  it('says that a footnote can\'t go in a cell, and puts none below the table', async () => {
    const s = await start();
    for (const cmd of ['insert-footnote', 'insert-endnote']) {
      s.said.length = 0;
      s.dm.run(cmd);
      expect(s.said.join()).toMatch(/click in the text first/);
    }
    expect(s.f.box?.cell).toEqual({ r: 0, c: 0 });
    expect(Object.keys(s.f.t.objects)).toEqual(['1']);
    expect(body(s.f)).toBe(`before\n${CH}\nafter`);
  }, 60000);
});

describe('a column inserted in a table', () => {
  const total = (t: TableData) => t.cols.reduce((a, b) => a + b, 0);
  it('keeps the table as wide as it was when it would pass the edge of the text', async () => {
    // (US Letter with 1 inch margins: 468 pt between them)
    const s = await open(doc(grid([['a', 'b', 'c']], [156, 156, 156])));
    into(s, 0, 2);
    s.dm.run('table-col-right');
    s.dm.run('table-col-left');
    expect(table(s.f).cols).toHaveLength(5);
    expect(total(table(s.f))).toBeCloseTo(468, 6);
    undo(s); undo(s);
    expect(table(s.f).cols).toEqual([156, 156, 156]);
  }, 60000);

  it('keeps the proportions of uneven columns, and lets a table with room grow', async () => {
    const s = await open(doc(grid([['a', 'b']], [300, 100])));
    into(s, 0, 0);
    s.dm.run('table-col-right');
    const [a, b, c] = table(s.f).cols;
    expect(a + b + c).toBeCloseTo(400, 6);
    expect(a / c).toBeCloseTo(3, 6);
    const small = await open(doc(grid([['a', 'b']], [100, 100])));
    into(small, 0, 0);
    small.dm.run('table-col-right');
    expect(table(small.f).cols).toEqual([100, 100, 100]);
  }, 60000);

  it('keeps a table in a cell inside that cell', async () => {
    const inner = grid([['x', 'y']], [60, 60]);
    const s = await open(doc(grid([[cellOf('', { runs: [{ text: CH, obj: 2 }] }), 'b']], [140, 100]), 'before', 'after', { objects: { 1: { kind: 'table', table: grid([[cellOf('', { runs: [{ text: CH, obj: 2 }] }), 'b']], [140, 100]) }, 2: { kind: 'table', table: inner } } } as Partial<DocText>));
    click(s.v, ...mid(s.f, 0, 0, 2));
    expect(s.f.box?.id).toBe(2);
    s.dm.run('table-col-right');
    expect(table(s.f, 2).cols).toHaveLength(3);
    expect(total(table(s.f, 2))).toBeCloseTo(120, 6);
  }, 60000);
});

describe('Undo of a change to a table', () => {
  const tab = () => document.querySelector('#doc-ribbon [data-doc-tab][aria-selected="true"]')?.getAttribute('data-doc-tab');
  it('leaves the Table tab in front, for Redo too, and goes to the nearest cell when the row has gone', async () => {
    const s = await open(doc(grid([['a', 'b'], ['c', 'd']])));
    into(s, 1, 1);
    document.querySelector<HTMLButtonElement>('#doc-ribbon [data-doc-tab="table"]')!.click();
    s.dm.run('table-row-below');
    expect([tab(), s.f.box?.cell]).toEqual(['table', { r: 2, c: 1 }]);
    undo(s);
    expect(table(s.f).rows).toHaveLength(2);
    expect([tab(), s.f.box?.cell]).toEqual(['table', { r: 1, c: 1 }]);
    redo(s);
    expect(table(s.f).rows).toHaveLength(3);
    expect(tab()).toBe('table');
  }, 60000);

  it('goes to another tab when the table itself is gone', async () => {
    const s = await open(doc(grid([['a', 'b'], ['c', 'd']])));
    into(s, 1, 1);
    document.querySelector<HTMLButtonElement>('#doc-ribbon [data-doc-tab="table"]')!.click();
    s.dm.run('table-delete');
    expect(tab()).not.toBe('table');
    undo(s);
    expect(table(s.f).rows).toHaveLength(2);
  }, 60000);
});
