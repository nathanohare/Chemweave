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

// a dictionary of the words these tests spell right
vi.mock('../src/text/spelling', async (orig) => {
  const real = await orig<typeof import('../src/text/spelling')>();
  return { ...real, loadSpeller: async () => new real.Speller({ english: 'the\nword\nyield\nfirst\ntable\na\nof', chemistry: '', lab: '' }) };
});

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

  it('does not mark it changed when Undo closed it and Redo opened it again', async () => {
    const s = await open({ runs: [{ text: 'Words' }] });
    const edits = s.f.edits;
    s.dm.run('header-edit');
    undo(s);
    expect(s.f.box).toBeNull();
    redo(s);
    expect(s.f.box?.hf?.kind).toBe('header');
    s.dm.run('hf-close');
    expect(s.f.edits).toBe(edits);
  }, 60000);
});

describe('inserting while typing in a table cell', () => {
  it('puts no Zotero footnote in a cell, and leaves the document as it was', async () => {
    const steps: [string, unknown[]][] = [['Application.getActiveDocument', []], ['Document.insertField', ['doc-1', 'Http', 1]], ['Document.complete', ['doc-1']]];
    let i = 0;
    const got: string[] = [];
    const zoteroPost = async (_e: string, b: string) => { got.push(b); const [command, args] = steps[Math.min(i++, steps.length - 1)]; return { status: 200, text: JSON.stringify({ command, arguments: args }) }; };
    const { dm, f } = await docMode(doc(grid([['a', 'b']])), { zoteroPost, flash: () => {} });
    (dm as unknown as { startCell(id: number, r: number, c: number): boolean }).startCell(1, 0, 0);
    dm.run('zotero-cite');
    await vi.waitFor(() => expect(got.length).toBeGreaterThan(2));
    await settle();
    expect(got[2]).toContain('not in a table cell');
    expect(Object.values(f.t.objects).map((o) => o.kind)).toEqual(['table']);
    expect(words(f)).toEqual([['a', 'b']]);
  }, 60000);

  it('puts a Zotero citation in the text in the cell, where the caret is', async () => {
    const steps: [string, (id: string) => unknown[]][] = [['Application.getActiveDocument', () => []], ['Document.insertField', () => ['doc-1', 'Http', 0]],
      ['Field.setText', (id) => ['doc-1', id, '(Doe, 2020)', false]], ['Document.complete', () => ['doc-1']]];
    let i = 0, id = '', done = false;
    const zoteroPost = async (_e: string, b: string) => {
      id = /"id":"?(\w+)/.exec(b)?.[1] ?? id;
      const [command, args] = steps[Math.min(i, steps.length - 1)];
      done = i++ >= steps.length;
      return { status: 200, text: JSON.stringify({ command, arguments: args(id) }) };
    };
    const { dm, f, ta } = await docMode(doc(grid([['ab', 'c']])), { zoteroPost, flash: () => {} });
    (dm as unknown as { startCell(id: number, r: number, c: number): boolean }).startCell(1, 0, 0);
    f.box!.ed.select(1, 1);
    dm.run('zotero-cite');
    await vi.waitFor(() => expect(i).toBeGreaterThanOrEqual(steps.length));
    await settle();
    expect(done).toBe(false);
    expect(body(f)).toBe(`before\n${CH}\nafter`);
    expect(words(f)[0][0]).toBe(`a${CH}b`);
    expect(Object.values(f.t.objects).map((o) => o.kind)).toEqual(['table', 'cite']);
    // (typing goes on there, with the citation as Zotero gave it)
    type(ta, 'x');
    expect(words(f)[0][0]).toBe(`a${CH}xb`);
    expect(JSON.stringify(f.t.objects)).toContain('(Doe, 2020)');
  }, 60000);

  it.each([['1', false], ['<sup>1</sup>', true]] as const)('(%s) typing on in the cell keeps a citation on the line where Zotero put it, or raised', async (html, up) => {
    const steps: [string, (id: string) => unknown[]][] = [['Application.getActiveDocument', () => []], ['Document.insertField', () => ['doc-1', 'Http', 0]],
      ['Field.setCode', (id) => ['doc-1', id, 'ITEM CSL_CITATION {}']], ['Field.setText', (id) => ['doc-1', id, html, true]], ['Document.complete', () => ['doc-1']]];
    let i = 0, id = '';
    const zoteroPost = async (_e: string, b: string) => {
      id = /"id":"?(\w+)/.exec(b)?.[1] ?? id;
      const [command, args] = steps[Math.min(i++, steps.length - 1)];
      return { status: 200, text: JSON.stringify({ command, arguments: args(id) }) };
    };
    const { dm, f, ta } = await docMode(doc(grid([['ab', 'c']])), { zoteroPost, flash: () => {} });
    (dm as unknown as { startCell(id: number, r: number, c: number): boolean }).startCell(1, 0, 0);
    f.box!.ed.select(1, 1);
    dm.run('zotero-cite');
    await vi.waitFor(() => expect(i).toBeGreaterThanOrEqual(steps.length));
    await settle();
    const raised = () => table(f).rows[0][0].runs.find((r) => r.obj !== undefined)!.sup;
    expect(!!raised()).toBe(up);
    type(ta, 'x');
    expect(!!raised()).toBe(up);
    expect(words(f)[0][0]).toBe(`a${CH}xb`);
  }, 60000);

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

describe('Find and Replace in the cells of a table', () => {
  const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
  const find = (s: Shown, what: string, with_?: string) => {
    s.dm.find(with_ !== undefined);
    const b = $<HTMLInputElement>('.df-find');
    b.value = what;
    b.dispatchEvent(new Event('input', { bubbles: true }));
    if (with_ !== undefined) $<HTMLInputElement>('.df-with').value = with_;
  };
  const count = () => $('.df-count').textContent;
  const next = (back = false) => $(back ? '[data-act="prev"]' : '[data-act="next"]').click();
  const at = (s: Shown) => [s.f.box?.cell ? `${s.f.box.id}:${s.f.box.cell.r},${s.f.box.cell.c}` : 'text', s.f.textEd.start, s.f.textEd.end];
  const start = () => open(doc(grid([['Entry', 'in toluene'], ['1', 'THF']]), 'toluene first', 'then toluene'));

  it('counts them with the text\'s, goes through them in reading order, and marks them on the page', async () => {
    const s = await start();
    s.f.ed.setCaret(0);
    find(s, 'toluene');
    expect([count(), at(s)]).toEqual(['1 of 3', ['text', 0, 7]]);
    next();
    expect([count(), at(s)]).toEqual(['2 of 3', ['1:0,1', 3, 10]]);
    next();
    expect([count(), at(s)]).toEqual(['3 of 3', ['text', 21, 28]]);
    next();
    expect(count()).toBe('1 of 3');
    next(true); next(true);
    expect([count(), at(s)]).toEqual(['2 of 3', ['1:0,1', 3, 10]]);
    const ov = s.v.overlay();
    expect([ov.found, ov.foundCells]).toEqual([[[0, 7], [21, 28]], [{ id: 1, r: 0, c: 1, start: 3, end: 10 }]]);
  }, 60000);

  it('finds a word that is only in a table in a cell of another, not across cells, and starts from the cell typed in', async () => {
    const outer = grid([[cellOf('', { runs: [{ text: 'x' }, { text: CH, obj: 2 }, { text: 'THF' }] }), 'THF']]);
    const s = await open(doc(outer, 'b', 'a', { objects: { 1: { kind: 'table', table: outer }, 2: { kind: 'table', table: grid([['DMF', 'TH', 'F']], [20, 20, 20]) } } } as Partial<DocText>));
    s.f.ed.setCaret(0);
    find(s, 'DMF');
    expect([count(), at(s)]).toEqual(['1 of 1', ['2:0,0', 0, 3]]);
    // (TH and F in two cells are not THF)
    find(s, 'THF');
    expect(count()).toBe('1 of 2');
    find(s, 'nowhere');
    expect(count()).toBe('Not found');
    $('[data-act="close"]').click();
    into(s, 0, 1);
    s.f.box!.ed.setCaret(0);
    find(s, 'THF');
    expect([count(), at(s)]).toEqual(['2 of 2', ['1:0,1', 0, 3]]);
  }, 60000);

  it('replaces the one selected in a cell, then goes to the next', async () => {
    const s = await start();
    s.f.ed.setCaret(0);
    find(s, 'toluene', 'benzene');
    next();
    $('[data-act="one"]').click();
    expect([body(s.f), words(s.f)]).toEqual([`toluene first\n${CH}\nthen toluene`, [['Entry', 'in benzene'], ['1', 'THF']]]);
    expect([count(), at(s)]).toEqual(['2 of 2', ['text', 21, 28]]);
    s.dm.run('undo');
    expect(words(s.f)[0][1]).toBe('in toluene');
  }, 60000);

  it('replaces all of them, the text\'s and the cells\', in one step of Undo', async () => {
    const s = await start();
    into(s, 1, 1);
    find(s, 'toluene', 'a');
    $('[data-act="all"]').click();
    expect([body(s.f), words(s.f)]).toEqual([`a first\n${CH}\nthen a`, [['Entry', 'in a'], ['1', 'THF']]]);
    expect(s.said.at(-1)).toMatch(/^Replaced 3 matches\./);
    s.dm.run('undo');
    expect([body(s.f), words(s.f)]).toEqual([`toluene first\n${CH}\nthen toluene`, [['Entry', 'in toluene'], ['1', 'THF']]]);
  }, 60000);

  it('tracks what it replaces in a cell, as in the text', async () => {
    const s = await open(doc(grid([['in toluene', 'b']]), 'toluene', 'x', { track: true }));
    find(s, 'toluene', 'THF');
    $('[data-act="all"]').click();
    const marks = (runs: TextRun[]) => runs.filter((r) => r.rev).map((r) => [r.text, JSON.parse(JSON.stringify(r.rev))]).map(([t, rev]) => [t, /del/.test(String(rev)) ? 'del' : 'ins']);
    expect(marks(s.f.t.runs)).toEqual([['toluene', 'del'], ['THF', 'ins']]);
    expect(marks(table(s.f).rows[0][0].runs)).toEqual([['toluene', 'del'], ['THF', 'ins']]);
    expect(count()).toBe('Not found');
  }, 60000);

  it('changes nothing in a protected document, and doesn\'t say it did', async () => {
    const s = await open(doc(grid([['in toluene', 'b']]), 'toluene', 'x', { protect: { edit: 'readOnly' } } as Partial<DocText>));
    const was = s.f.t;
    find(s, 'toluene', 'THF');
    $('[data-act="all"]').click();
    $('[data-act="one"]').click();
    expect(s.f.t).toBe(was);
    expect(s.said.join()).not.toMatch(/Replaced/);
    expect(count()).toMatch(/of 2$|^2 found/);
  }, 60000);
});

describe('spelling in the cells of a table', () => {
  const start = async () => {
    const s = await open(doc(grid([['the wrod', 'yield'], ['teh', 'a']]), 'the frist table', 'teh yield'));
    s.v.overlay();
    await settle();
    return s;
  };
  const cells = (s: Shown) => (s.v.overlay().cellSquiggles as { r: number; c: number; start: number; end: number }[] | undefined)?.map((x) => [x.r, x.c, x.start, x.end]);
  const pane = () => ({
    kind: document.querySelector('.proof-pane .pp-kind')?.textContent,
    word: document.querySelector('.proof-pane mark')?.textContent,
    press: (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.proof-pane button')].find((b) => b.textContent === label)!.click(),
  });

  it('underlines misspelled words, but not the one being typed', async () => {
    const s = await start();
    expect(cells(s)).toEqual([[0, 0, 4, 8], [1, 0, 0, 3]]);
    into(s, 1, 0);
    expect(cells(s)).toEqual([[0, 0, 4, 8]]);
    // (the text's own are still underlined while a cell is typed in)
    expect(s.v.overlay().squiggles).toHaveLength(2);
    type(s.ta, ' ');
    expect(cells(s)).toEqual([[0, 0, 4, 8], [1, 0, 0, 3]]);
  }, 60000);

  it('goes through them with Spelling & Grammar, and changes one in its cell in one step of Undo', async () => {
    const s = await start();
    s.f.ed.setCaret(0);
    s.dm.run('spelling-grammar');
    expect(pane().word).toBe('frist');
    pane().press('Ignore Once');
    expect([pane().word, s.f.box?.cell, s.f.box?.ed.start, s.f.box?.ed.end]).toEqual(['wrod', { r: 0, c: 0 }, 4, 8]);
    pane().press('Change');
    expect(words(s.f)[0][0]).toBe('the word');
    expect([pane().word, s.f.box?.cell]).toEqual(['teh', { r: 1, c: 0 }]);
    pane().press('Change All');
    expect([body(s.f), words(s.f)]).toEqual([`the frist table\n${CH}\nthe yield`, [['the word', 'yield'], ['the', 'a']]]);
    expect(s.said.at(-1)).toBe('2 changed.');
    s.dm.run('undo');
    expect([body(s.f), words(s.f)]).toEqual([`the frist table\n${CH}\nteh yield`, [['the word', 'yield'], ['teh', 'a']]]);
    s.dm.run('undo');
    expect(words(s.f)[0][0]).toBe('the wrod');
  }, 60000);

  it('offers the right words on a right-click in a cell', async () => {
    const s = await start();
    into(s, 0, 0);
    const x = s.f.box!.ed.layout().lines[0];
    mouse(s.v, 'contextmenu', x.x + x.width - 4, x.y - 2);
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const word = items.find((i) => i.textContent?.trim() === 'word');
    expect(items.some((i) => i.textContent?.includes('Add to Dictionary'))).toBe(true);
    word!.click();
    expect(words(s.f)[0][0]).toBe('the word');
  }, 60000);

  it('starts at the cell typed in', async () => {
    const s = await start();
    into(s, 1, 0);
    s.f.box!.ed.setCaret(0);
    s.dm.run('spelling-grammar');
    expect([pane().word, s.f.box?.cell]).toEqual(['teh', { r: 1, c: 0 }]);
  }, 60000);
});

describe('a column\'s border dragged with the mouse', () => {
  /** A place on the right edge of a column, in a row. */
  const edge = (f: DocFile, r: number, c: number, id = 1): [number, number] => { const tb = f.layout().tables.get(id)!; return [tb.rows[r].x + tb.xs[c + 1], tb.rows[r].y + tb.hs[r] / 2]; };
  const cursor = (s: Shown, x: number, y: number) => { mouse(s.v, 'pointermove', x, y); return s.v.scroller.style.cursor; };
  const by = (s: Shown, at: [number, number], dx: number) => drag(s.v, at, [at[0] + dx, at[1]]);
  const start = (cols = [100, 100, 100], rows: (string | TableCell)[][] = [['a', 'b', 'c'], ['d', 'e', 'f']]) => open(doc(grid(rows, cols)));

  it('shows the resize pointer on a border, and changes the two columns beside it in one step of Undo', async () => {
    const s = await start();
    into(s, 1, 0);
    const [x, y] = edge(s.f, 0, 0);
    expect([cursor(s, x, y), cursor(s, x + 3, y), cursor(s, x - 3, y)]).toEqual(['col-resize', 'col-resize', 'col-resize']);
    expect(cursor(s, x + 20, y)).not.toBe('col-resize');
    by(s, [x, y], 30);
    expect(table(s.f).cols).toEqual([130, 70, 100]);
    // (typing stays where it was)
    expect([s.f.box?.cell, s.f.box?.ed.focus]).toEqual([{ r: 1, c: 0 }, 1]);
    undo(s);
    expect(table(s.f).cols).toEqual([100, 100, 100]);
    redo(s);
    expect(table(s.f).cols).toEqual([130, 70, 100]);
  }, 60000);

  it('changes only the last column with the table\'s right edge, no further than the text\'s', async () => {
    const s = await start();
    by(s, edge(s.f, 0, 2), -40);
    expect(table(s.f).cols).toEqual([100, 100, 60]);
    by(s, edge(s.f, 0, 2), 900);
    // (468 pt between a US Letter page's 1 inch margins)
    expect(table(s.f).cols).toEqual([100, 100, 268]);
  }, 60000);

  it('leaves each column at least a letter or two wide', async () => {
    const s = await start();
    by(s, edge(s.f, 0, 0), -300);
    expect(table(s.f).cols).toEqual([18, 182, 100]);
    by(s, edge(s.f, 0, 0), 500);
    expect(table(s.f).cols).toEqual([182, 18, 100]);
  }, 60000);

  it('follows the pointer on a centered table', async () => {
    const s = await start();
    s.f.ed.update({ ...s.f.t, paras: [{}, { align: 'center' }, {}] } as DocText);
    const at = edge(s.f, 0, 2);
    by(s, at, 20);
    expect(table(s.f).cols).toEqual([100, 100, 140]);
    expect(edge(s.f, 0, 2)[0]).toBeCloseTo(at[0] + 20, 6);
  }, 60000);

  it('leaves the right edge of a table at the right margin where it is', async () => {
    const s = await start();
    s.f.ed.update({ ...s.f.t, paras: [{}, { align: 'right' }, {}] } as DocText);
    const at = edge(s.f, 0, 2);
    expect(cursor(s, ...at)).not.toBe('col-resize');
    by(s, at, -40);
    expect(table(s.f).cols).toEqual([100, 100, 100]);
    by(s, edge(s.f, 0, 1), -40);
    expect(table(s.f).cols).toEqual([100, 60, 140]);
  }, 60000);

  it('knows how a table in a cell is aligned there', async () => {
    const inner = grid([['x', 'y']], [40, 40]);
    const holder: TableCell = { runs: [{ text: CH, obj: 2 }], paras: [{ align: 'right' }] };
    const d = doc(grid([[holder, 'b']], [200, 100]));
    const s = await open({ ...d, objects: { ...d.objects, 2: { kind: 'table', table: inner } } } as Partial<DocText>);
    const align = (id: number) => (s.dm as unknown as { tableAlign(f: DocFile, id: number): string | undefined }).tableAlign(s.f, id);
    expect(align(2)).toBe('right');
    expect(align(1)).not.toBe('right');
  }, 60000);

  it('leaves typing in a text box or footnote where it was', async () => {
    for (const o of [{ kind: 'note', runs: [{ text: 'a note' }] }, { kind: 'textbox', runs: [{ text: 'a box here' }], w: 100, h: 40 }]) {
      const d = doc(grid([['a', 'b', 'c']]));
      const s = await open({ ...d, runs: [...d.runs!, { text: CH, obj: 2 }], objects: { ...d.objects, 2: o } } as Partial<DocText>);
      (s.dm as unknown as { startBox(id: number): boolean }).startBox(2);
      s.f.box!.ed.select(2, 4);
      by(s, edge(s.f, 0, 0), 30);
      expect(table(s.f).cols).toEqual([130, 70, 100]);
      expect([s.f.box?.id, s.f.box?.ed.start, s.f.box?.ed.end]).toEqual([2, 2, 4]);
    }
  }, 60000);

  it('is not found inside a merged cell, but in the rows above and below it', async () => {
    const s = await start([100, 100, 100], [[cellOf('wide', { span: 2 }), '', 'c'], ['d', 'e', 'f']]);
    expect(cursor(s, ...edge(s.f, 0, 0))).not.toBe('col-resize');
    expect(cursor(s, ...edge(s.f, 0, 1))).toBe('col-resize');
    by(s, edge(s.f, 1, 0), 10);
    expect(table(s.f).cols).toEqual([110, 90, 100]);
    expect(table(s.f).rows[0][0].span).toBe(2);
  }, 60000);

  it('is dropped by Escape, and by a pointer the system takes over', async () => {
    const s = await start();
    const [x, y] = edge(s.f, 0, 0);
    for (const stop of [() => press(s.ta, 'Escape'), () => mouse(s.v, 'pointercancel', x + 30, y)]) {
      const was = s.f.t;
      mouse(s.v, 'pointerdown', x, y);
      mouse(s.v, 'pointermove', x + 30, y);
      expect(s.v.overlay().columnEdge).toEqual({ id: 1, x: x + 30 });
      stop();
      expect(s.v.overlay().columnEdge).toBeUndefined();
      mouse(s.v, 'pointerup', x + 30, y);
      expect(s.f.t).toBe(was);
    }
  }, 60000);

  it('pressed and let go without moving, is a click in the cell', async () => {
    const s = await start();
    const [x, y] = edge(s.f, 1, 0);
    click(s.v, x - 1, y);
    expect(s.f.box?.cell).toEqual({ r: 1, c: 0 });
    expect(table(s.f).cols).toEqual([100, 100, 100]);
    mouse(s.v, 'pointermove', x - 40, y);
    expect(s.f.box?.ed.collapsed).toBe(true);
  }, 60000);
});

const clipEvent = (kind: string, data: Record<string, string> = {}) => {
  const set: Record<string, string> = {};
  const e = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => data[k] ?? '', types: Object.keys(data), files: [], items: [] } });
  return { e, set };
};

describe('a block of cells chosen by dragging across them', () => {
  const rows = [['Entry', 'Solvent', 'Yield'], ['1', 'toluene', '85'], ['2', 'THF', '91']];
  /** The four cells at the bottom left, dragged across. */
  const start = async (more: Partial<DocText> = {}, r: (string | TableCell)[][] = rows) => { const s = await open(doc(grid(r), 'before', 'after', more)); block(s, [1, 0], [2, 1]); return s; };
  const which = (f: DocFile, on: (r: TextRun) => unknown) => table(f).rows.map((r) => r.map((c) => (c.runs.some((x) => x.text) && c.runs.every(on) ? 'x' : '.')).join(''));

  it('takes bold, italic, a font and a size in every cell, each one step of Undo', async () => {
    const s = await start();
    press(s.ta, 'i', { ctrlKey: true });
    expect(which(s.f, (r) => r.italic)).toEqual(['...', 'xx.', 'xx.']);
    s.dm.run('doc-bold');
    expect(which(s.f, (r) => r.bold)).toEqual(['...', 'xx.', 'xx.']);
    // (all of it bold: Bold takes it off again)
    s.dm.run('doc-bold');
    expect(which(s.f, (r) => r.bold)).toEqual(['...', '...', '...']);
    const size = document.querySelector<HTMLInputElement>('#doc-size')!;
    size.value = '20';
    size.dispatchEvent(new Event('change'));
    expect(which(s.f, (r) => r.size === 20)).toEqual(['...', 'xx.', 'xx.']);
    undo(s);
    expect([which(s.f, (r) => r.size === 20), which(s.f, (r) => r.italic)]).toEqual([['...', '...', '...'], ['...', 'xx.', 'xx.']]);
    undo(s); undo(s); undo(s);
    expect(which(s.f, (r) => r.italic)).toEqual(['...', '...', '...']);
    expect(words(s.f)).toEqual(rows);
  }, 60000);

  it('takes alignment and case, cells with several paragraphs and empty ones too', async () => {
    const s = await start({}, [['a', 'b', 'c'], [cellOf('one\ntwo'), '', 'x'], ['three', 'four', 'y']]);
    s.dm.run('doc-align-right');
    const aligns = table(s.f).rows.map((r) => r.map((c) => (c.paras ?? []).map((p) => p.align ?? '-').join()));
    expect(aligns).toEqual([['', '', ''], ['right,right', 'right', ''], ['right', 'right', '']]);
    s.dm.run('case-upper');
    expect(words(s.f)).toEqual([['a', 'b', 'c'], ['ONE\nTWO', '', 'x'], ['THREE', 'FOUR', 'y']]);
  }, 60000);

  it('takes an indent only when every one of the cells has room for it', async () => {
    const s = await start();
    s.f.ed.update({ ...s.f.t, objects: { 1: { kind: 'table', table: { ...table(s.f), cols: [200, 40, 60] } } } } as DocText);
    block(s, [1, 0], [2, 1]);
    const indent = (v: string) => { const el = document.querySelector<HTMLInputElement>('#doc-ind-left')!; el.value = v; el.dispatchEvent(new Event('change')); };
    const all = () => table(s.f).rows.slice(1).flatMap((r) => r.slice(0, 2).map((c) => c.paras?.[0]?.indent ?? 0));
    indent('1');
    expect(all()).toEqual([0, 0, 0, 0]);
    indent('0.1');
    expect(all()).toEqual([7.2, 7.2, 7.2, 7.2]);
  }, 60000);

  it('takes a command\'s key with no Ctrl in it, as Shift+F3', async () => {
    const s = await start({}, [['x', 'y'], ['aa', 'bb'], ['cc', 'dd']]);
    press(s.ta, 'F3', { shiftKey: true });
    expect(words(s.f)).toEqual([['x', 'y'], ['Aa', 'Bb'], ['Cc', 'Dd']]);
  }, 60000);

  it('is let go by a right-click outside it, and kept by one inside', async () => {
    const s = await start();
    mouse(s.v, 'contextmenu', ...mid(s.f, 2, 0));
    s.dm.run('doc-bold');
    expect(which(s.f, (r) => r.bold)).toEqual(['...', 'xx.', 'xx.']);
    s.dm.run('doc-bold');
    mouse(s.v, 'contextmenu', ...mid(s.f, 0, 2));
    s.f.box!.ed.selectAll();
    s.dm.run('doc-bold');
    expect(which(s.f, (r) => r.bold)).toEqual(['..x', '...', '...']);
  }, 60000);

  it('is cleared by Delete, Backspace and the Delete command, in one step of Undo, the cells kept', async () => {
    for (const go of [(s: Shown) => press(s.ta, 'Delete'), (s: Shown) => press(s.ta, 'Backspace'), (s: Shown) => { s.dm.run('delete'); }]) {
      const s = await start();
      go(s);
      expect(words(s.f)).toEqual([rows[0], ['', '', '85'], ['', '', '91']]);
      undo(s);
      expect(words(s.f)).toEqual(rows);
    }
  }, 90000);

  it('is marked deleted, and its new look as a formatting change, with changes tracked', async () => {
    const s = await start({ track: true });
    press(s.ta, 'Delete');
    expect(words(s.f)).toEqual(rows);
    expect(which(s.f, (r) => /del/.test(String(r.rev)))).toEqual(['...', 'xx.', 'xx.']);
  }, 60000);

  it('changes nothing in a protected document', async () => {
    const s = await start({ protect: { edit: 'readOnly' } } as Partial<DocText>);
    const was = s.f.t;
    press(s.ta, 'Delete');
    s.dm.run('doc-bold');
    expect(s.f.t).toBe(was);
  }, 60000);

  it('is copied as a table of those cells, which pastes back as one with their look', async () => {
    const s = await start();
    s.dm.run('doc-bold');
    // (the hidden field holds the cells' text, so the ribbon's Copy has something selected to copy)
    expect(s.ta.value).toBe('1\ttoluene\n2\tTHF\n');
    const copy = clipEvent('copy');
    s.ta.dispatchEvent(copy.e);
    expect(copy.set['text/plain'].trim().split(/\r?\n/)).toEqual(['1\ttoluene', '2\tTHF']);
    expect(copy.set['text/html']).toMatch(/<table[^]*toluene[^]*THF/);
    // (without the copy's own stamp, whose random letters and digits can hold an 85)
    expect(copy.set['text/html'].replace(/ data-chemweave-copy="[^"]*"/, '')).not.toMatch(/Solvent|85/);
    expect(words(s.f)).toEqual(rows);
    press(s.ta, 'Escape'); press(s.ta, 'Escape');
    s.f.ed.setCaret(s.f.ed.text.length);
    s.ta.dispatchEvent(clipEvent('paste', copy.set).e);
    await settle();
    const ids = Object.keys(s.f.t.objects).map(Number).filter((i) => i !== 1);
    expect(ids).toHaveLength(1);
    expect(words(s.f, ids[0])).toEqual([['1', 'toluene'], ['2', 'THF']]);
    expect([table(s.f, ids[0]).cols, table(s.f, ids[0]).lines, table(s.f, ids[0]).rows[1][1].runs[0].bold]).toEqual([[100, 100], 'grid', true]);
    expect(body(s.f)).toBe(`before\n${CH}\nafter${CH}`);
  }, 60000);

  it('is cut: copied, and its cells cleared', async () => {
    const s = await start();
    const cut = clipEvent('cut');
    s.ta.dispatchEvent(cut.e);
    expect(cut.set['text/plain'].trim().split(/\r?\n/)).toEqual(['1\ttoluene', '2\tTHF']);
    expect(words(s.f)).toEqual([rows[0], ['', '', '85'], ['', '', '91']]);
    undo(s);
    expect(words(s.f)).toEqual(rows);
  }, 60000);

  it('keeps a merged cell in it merged', async () => {
    const s = await open(doc(grid([['a', 'b', 'c'], [cellOf('wide', { span: 2 }), '', 'd'], ['e', 'f', 'g']])));
    block(s, [1, 0], [2, 1]);
    const copy = clipEvent('copy');
    s.ta.dispatchEvent(copy.e);
    const own = JSON.parse(copy.set[Object.keys(copy.set).find((k) => k.startsWith('application/'))!]) as { runs: TextRun[]; objects: Record<number, { table: TableData }> };
    const t = own.objects[own.runs[0].obj!].table;
    expect([t.rows.map((r) => r.map((c) => plain(c.runs))), t.rows[0][0].span]).toEqual([[['wide', ''], ['e', 'f']], 2]);
  }, 60000);

  it('is let go by typing and Select All, which then work in the one cell', async () => {
    const s = await start();
    press(s.ta, 'a', { ctrlKey: true });
    press(s.ta, 'Delete');
    expect(words(s.f)).toEqual([rows[0], ['', 'toluene', '85'], rows[2]]);
  }, 60000);
});
