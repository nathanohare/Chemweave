// @vitest-environment jsdom
//
// Commands in Document mode on a paragraph with line breaks and in table cells (coordinators issue 1698):
// one describe for each of the later lines of changes/c-tables-1698.md, in their order.

import { describe, expect, it, vi } from 'vitest';
import { docMode, press, type } from './doc-mode-harness';
import type { DocumentMode } from '../src/ui/doc-mode';
import type { DocFile } from '../src/document/doc-file';
import type { DocText } from '../src/document/document';
import type { TableCell, TableData, TextRun } from '../src/model';

const answers: { math: { tex: string; display: boolean } | null; ask: Record<string, string> } = { math: null, ask: {} };
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async () => answers.ask }));
vi.mock('../src/ui/equation-dialog', async (orig) => ({ ...(await orig<object>()), askEquation: async () => answers.math }));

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
const body = (f: DocFile): string => plain(f.t.runs);
const undo = (s: Shown) => press(s.ta, 'z', { ctrlKey: true });
const redo = (s: Shown) => press(s.ta, 'y', { ctrlKey: true });

describe('a style given to one line of a paragraph with line breaks', () => {
  const three = (): Partial<DocText> => ({ runs: [{ text: 'one\ntwo\nthree' }], paras: [{}, { soft: true }, {}] });
  const styles = (s: Shown) => s.f.t.paras.map((p) => p.style ?? 'Normal');
  it('is given to the whole paragraph', async () => {
    for (const at of [1, 5]) {
      const s = await open(three());
      s.f.ed.setCaret(at);
      s.dm.run('style-h1');
      expect(styles(s), String(at)).toEqual(['Heading1', 'Heading1', 'Normal']);
      expect(s.f.t.paras[1].soft).toBe(true);
    }
  }, 60000);
  it('leaves a table above the line as it is', async () => {
    const s = await open({ ...doc(grid([['a', 'b']]), 'before', 'Totals'), paras: [{}, {}, { soft: true }] });
    s.f.ed.setCaret(body(s.f).length);
    s.dm.run('style-h1');
    expect(styles(s)).toEqual(['Normal', 'Normal', 'Heading1']);
  }, 60000);
  it('is by New Style too', async () => {
    const s = await open(three());
    s.f.ed.setCaret(5);
    answers.ask = { name: 'Notes on yield', kind: 'para' };
    await (s.dm as unknown as { newStyle(): Promise<void> }).newStyle();
    const [a, b, c] = styles(s);
    expect([a === b, a === 'Normal', c]).toEqual([true, false, 'Normal']);
    expect(s.f.t.paras[1].soft).toBe(true);
  }, 60000);
});

describe('Thesaurus in a table cell', () => {
  it('looks up the word in the cell and leaves typing there', async () => {
    const s = await open(doc(grid([['rapid', 'b']])));
    into(s, 0, 0);
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return { ok: true, json: async () => [{ word: 'fast' }] }; });
    s.dm.run('thesaurus');
    await settle();
    vi.unstubAllGlobals();
    expect(s.f.box?.cell).toEqual({ r: 0, c: 0 });
    expect(asked[0]).toContain('=rapid&');
    document.querySelector<HTMLButtonElement>('.th-list button')!.click();
    expect(plain(table(s.f).rows[0][0].runs)).toBe('fast');
  }, 60000);
});

describe('Increase Indent in a narrow table cell', () => {
  const indents = (s: Shown) => table(s.f).rows[0].map((c) => c.paras?.[0]?.indent ?? 0);
  it('stops where the text would have no room, and says so', async () => {
    const s = await open(doc(grid([['a', 'b']], [60, 60])));
    into(s, 0, 0);
    for (let i = 0; i < 6; i++) s.dm.run('doc-indent');
    // (a cell 60 points wide keeps half the room between its margins for its text)
    expect(indents(s)[0]).toBeGreaterThan(0);
    expect(indents(s)[0]).toBeLessThan(30);
    expect(s.said.join()).toContain('no room');
  }, 60000);
  it('does for a block of cells', async () => {
    const s = await open(doc(grid([['a', 'b']], [60, 60])));
    block(s, [0, 0], [0, 1]);
    for (let i = 0; i < 6; i++) s.dm.run('doc-indent');
    expect(indents(s)[0]).toBe(indents(s)[1]);
    expect(indents(s)[0]).toBeGreaterThan(0);
    expect(indents(s)[0]).toBeLessThan(30);
  }, 60000);
});

describe('Increase Indent on several paragraphs', () => {
  it('indents those with room when one has none', async () => {
    const s = await open(doc(grid([['a', 'b']], [40, 300])));
    block(s, [0, 0], [0, 1]);
    for (let i = 0; i < 3; i++) s.dm.run('doc-indent');
    expect(table(s.f).rows[0].map((c) => c.paras?.[0]?.indent ?? 0)).toEqual([0, 54]);
    const t = await open({ runs: [{ text: 'one\ntwo' }], paras: [{ indent: 432 }, {}] });
    t.f.ed.selectAll();
    press(t.ta, 'Tab');
    expect(t.f.t.paras.map((p) => p.indent)).toEqual([432, 36]);
  }, 60000);
});

describe('Decrease Indent with no indent to take off', () => {
  it('adds no step of Undo and keeps Redo', async () => {
    const s = await open({ runs: [{ text: 'words' }] });
    s.f.ed.type('x');
    undo(s);
    const t = s.f.t;
    s.dm.run('doc-outdent');
    expect(s.f.t).toBe(t);
    redo(s);
    expect(plain(s.f.t.runs)).toContain('x');
  }, 60000);
});

describe('an equation put in a table cell where something was typed first', () => {
  it('is one step of Undo', async () => {
    const s = await open(doc(grid([['', 'b']])));
    into(s, 0, 0);
    type(s.ta, 'by ');
    answers.math = { tex: 'E=mc^2', display: false };
    s.dm.run('insert-equation');
    await settle();
    const cell = () => plain(table(s.f).rows[0][0].runs);
    expect(cell()).toBe(`by ${CH}`);
    undo(s);
    expect(cell()).toBe('by ');
    undo(s);
    expect(cell()).toBe('');
  }, 60000);
});

describe('a table in a cell of a column aligned right', () => {
  it('stays at the right, so its right edge is not one to drag', async () => {
    const holder: TableCell = { runs: [{ text: CH, obj: 2 }] };
    const inner = grid([['x', 'y']], [40, 40]);
    for (const outer of [{ ...grid([[holder, 'b']], [200, 100]), align: ['right', 'left'] }, grid([[{ ...holder, align: 'right' }, 'b']], [200, 100])] as TableData[]) {
      const d = doc(outer);
      const s = await open({ ...d, objects: { ...d.objects, 2: { kind: 'table', table: inner } } } as Partial<DocText>);
      expect((s.dm as unknown as { tableAlign(f: DocFile, id: number): string | undefined }).tableAlign(s.f, 2)).toBe('right');
    }
  }, 60000);
});
