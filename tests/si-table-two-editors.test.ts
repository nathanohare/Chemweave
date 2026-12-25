// @vitest-environment jsdom
//
// A table open in its editor while its file is changed by another program, person or editor: the
// next save has what both did, by the rows and columns, and says so where both changed one cell.
import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { deleteRow, insertColumn, insertRow, MAX_EDITED_CELLS, squareUp, tableIds } from '../src/si/tables';
import { selectIn, selectionIn, SiRichBox } from '../src/ui/si-rich';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import type { Told } from '../src/si/table-merge';
import { fixture } from './si-merge-fixture';

// (jsdom gives focus by the attribute, and doesn't write it when the property is set, as browsers do)
Object.defineProperty(HTMLElement.prototype, 'contentEditable', { configurable: true, get(this: HTMLElement) { return this.getAttribute('contenteditable') ?? 'inherit'; }, set(this: HTMLElement, v: string) { this.setAttribute('contenteditable', v); } });

const TEXT = 's-c1aa3466', ID = 't-1ece4eb2';
type Table = any;
const cells = (rows: string[][]) => rows.map((r) => r.map((text) => ({ text })));
const textsOf = (t: Table): string[][] => t.rows.map((r: any[]) => r.map((c) => c?.text ?? ''));
const START = [['Substrate', 'Yield'], ['Toluene', '81'], ['Benzene', '74'], ['Anisole', '92']];

async function open(rows = START) {
  const folder = new MemoryFolder(); folder.files = new Map(fixture());
  const p = await SiProject.open(folder), s = p.sections.find((x) => x.id === TEXT)!;
  const path = [...folder.files.keys()].find((k) => k.endsWith(`${ID}.json`))!;
  const raw = (): Table => JSON.parse(new TextDecoder().decode(folder.files.get(path)));
  const put = (t: Table): void => { folder.files.set(path, new TextEncoder().encode(JSON.stringify(t))); };
  put({ ...raw(), header_rows: 1, columns: rows[0].map(() => 'center'), rows: cells(rows), chemweave_ids: undefined });
  const read = async (): Promise<Table> => { const t = (await p.readTable(s, ID))! as Table; squareUp(t); tableIds(t); return t; };
  /** Changed in Chemweave, in another window; or by a program that knows nothing of the rows' IDs. */
  const other = async (how: string, f: (t: Table) => void): Promise<void> => { if (how === 'in Chemweave') { const t = await read(); f(t); await p.writeTable(s, t); } else { const t = raw(); f(t); put(t); } };
  return { p, s, raw, put, read, other };
}
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const row = (...r: string[]) => cells([r])[0];

describe('a table saved from its editor after its file was changed', () => {
  for (const how of ['in Chemweave', 'by another program']) {
    it(`has the rows added there and what was typed here (${how})`, async () => {
      const o = await open(), mine = await o.read(), base = copy(mine);
      await o.other(how, (t) => { if (how === 'in Chemweave') { insertRow(t, 2); insertRow(t, 5); t.rows[2] = row('Furan', '55'); t.rows[5] = row('Thiophene', '60'); } else { t.rows.splice(2, 0, row('Furan', '55')); t.rows.push(row('Thiophene', '60')); } });
      mine.rows[3][1].text = '93';
      const said: Told[] = [];
      await o.p.saveTableEdits(o.s, ID, mine, undefined, base, { changed: ({ replaced, isBoth }) => said.push({ replaced, isBoth }) });
      const isOther = how !== 'in Chemweave', want = isOther ? [...START.slice(0, 3), ['Anisole', '93'], START[0], START[1], ['Furan', '55'], START[2], START[3], ['Thiophene', '60']] : [START[0], START[1], ['Furan', '55'], START[2], ['Anisole', '93'], ['Thiophene', '60']];
      expect(textsOf(o.raw())).toEqual(want);
      // (the editor's own table has them too, for its next save)
      expect(textsOf(mine)).toEqual(want);
      expect(said).toEqual([{ replaced: [], isBoth: isOther }]);
      const ids = o.raw().chemweave_ids;
      expect([ids.rows.length, new Set(ids.rows).size, ids.cols.length]).toEqual([want.length, want.length, 2]);
      expect((await o.p.readTable(o.s, ID))!.chemweave_ids).toEqual(ids);
    });

    it(`has a row taken out there or here, and a column added there (${how})`, async () => {
      const o = await open(), mine = await o.read(), base = copy(mine);
      await o.other(how, (t) => { if (how === 'in Chemweave') { deleteRow(t, 1); insertColumn(t, 2); } else { t.rows.splice(1, 1); t.columns.push('left'); for (const r of t.rows) r.push({ text: '' }); } t.rows[0][2].text = 'Note'; t.rows[1][2].text = 'dry'; });
      deleteRow(mine, 3); mine.rows[2][1].text = '75';
      const isOther = how !== 'in Chemweave';
      await o.p.saveTableEdits(o.s, ID, mine, undefined, base);
      // (without IDs it is not certain that the row noted there is the one whose value was changed here: both tables)
      expect(textsOf(o.raw())).toEqual(isOther ? [['Substrate', 'Yield', ''], ['Toluene', '81', ''], ['Benzene', '75', ''], ['Substrate', 'Yield', 'Note'], ['Benzene', '74', 'dry'], ['Anisole', '92', '']] : [['Substrate', 'Yield', 'Note'], ['Benzene', '75', 'dry']]);
      expect(o.raw().chemweave_ids.cols).toHaveLength(3);
      expect(o.raw().columns).toHaveLength(3);
    });

    it(`keeps what was typed here where both changed one cell, and says so (${how})`, async () => {
      const o = await open(), mine = await o.read(), base = copy(mine);
      await o.other(how, (t) => { t.rows[1][1].text = '85'; t.rows[2][1].text = '70'; });
      mine.rows[1][1].text = '88';
      const said: Told[] = [];
      await o.p.saveTableEdits(o.s, ID, mine, undefined, base, { changed: ({ replaced, isBoth }) => said.push({ replaced, isBoth }) });
      const isOther = how !== 'in Chemweave';
      expect(textsOf(o.raw())).toEqual(isOther ? [START[0], ['Toluene', '88'], START[2], START[3], START[0], ['Toluene', '85'], ['Benzene', '70'], START[3]] : [START[0], ['Toluene', '88'], ['Benzene', '70'], START[3]]);
      expect(said).toEqual([isOther ? { replaced: [], isBoth: true } : { replaced: ['“85”'], isBoth: false }]);
    });
  }

  it('keeps many rows added by another program', async () => {
    const o = await open(), mine = await o.read(), base = copy(mine);
    await o.other('by another program', (t) => { for (let i = 0; i < 1000; i++) t.rows.push(row(`Row ${i}`, String(i))); });
    mine.rows[1][1].text = '88';
    await o.p.saveTableEdits(o.s, ID, mine, undefined, base);
    expect(o.raw().rows).toHaveLength(1008);
    expect(textsOf(o.raw())[1]).toEqual(['Toluene', '88']);
  });

  it('keeps the rows’ IDs when only a column was added there and only a cell typed here', async () => {
    const o = await open(), mine = await o.read(); insertRow(mine, 2); await o.p.writeTable(o.s, mine);
    const base = copy(mine), { rows } = mine.chemweave_ids;
    await o.other('in Chemweave', (t) => { insertColumn(t, 2); });
    mine.rows[1][1].text = '88';
    await o.p.saveTableEdits(o.s, ID, mine, undefined, base);
    expect(o.raw().chemweave_ids.rows).toEqual(rows);
    expect(o.raw().chemweave_ids.cols).toHaveLength(3);
  });

  it('is not saved when the two together are too many cells', async () => {
    const half = Math.floor(MAX_EDITED_CELLS / 4) + 1, many = (x: string) => Array.from({ length: half }, (_, i) => [`${x}${i}`, '']);
    const o = await open(), mine = await o.read(), base = copy(mine);
    await o.other('by another program', (t) => { t.rows.push(...cells(many('a'))); });
    const was = o.raw();
    mine.rows.push(...cells(many('b'))); delete mine.chemweave_ids; tableIds(mine);
    await expect(o.p.saveTableEdits(o.s, ID, mine, undefined, base)).rejects.toThrow('more than 20,000 cells');
    expect(o.raw()).toEqual(was);
    expect(mine.rows).toHaveLength(4 + half);
  }, 30_000);
});

describe('the editor itself', () => {
  async function shown(rows = START, host: object = {}) {
    const o = await open(rows), flashes: string[] = [];
    const e = new SiTableEditor({ project: o.p, section: o.s, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, cellsBeside: () => 0, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f(), ...host } as unknown as SiTableHost, ID, 'Table S1');
    document.body.replaceChildren(e.el);
    await e.load();
    const box = (r: number, c: number): HTMLElement => e.el.querySelector(`td[data-r="${r}"][data-c="${c}"] .si-rich`)!;
    /** Typed, and not saved yet. */
    const type = (r: number, c: number, text: string): void => { const b = box(r, c); b.dispatchEvent(new Event('focus')); b.textContent = text; b.dispatchEvent(new Event('input', { bubbles: true })); };
    const sel = () => (e as unknown as { sel: object }).sel;
    return { ...o, e, flashes, box, type, sel, typeIn: async (r: number, c: number, text: string) => { type(r, c, text); await e.commit(); await e.settled(); } };
  }
  const addFuran = (t: Table): void => { insertRow(t, 1); t.rows[1] = row('Furan', '55'); };

  it('shows the rows that came from the file, and types on in the same cell', async () => {
    const { e, other, typeIn, sel, box, flashes, raw } = await shown();
    await other('in Chemweave', (t) => { addFuran(t); t.rows[2][1].text = '85'; });
    await typeIn(1, 1, '88');
    expect(e.el.querySelectorAll('tr')).toHaveLength(5);
    expect(sel()).toMatchObject({ r: 2, c: 1 });
    expect(box(2, 1).textContent).toBe('88');
    expect(flashes).toEqual(['This table was also changed in the project’s folder. What you entered was kept in place of “85”.']);
    await typeIn(3, 1, '79');
    expect(textsOf(raw())).toEqual([START[0], ['Furan', '55'], ['Toluene', '88'], ['Benzene', '79'], START[3]]);
    expect(flashes).toHaveLength(1);
  });

  it('says that the file’s table is below what was typed, when the two can’t be put together', async () => {
    const { other, typeIn, flashes, raw } = await shown();
    await other('by another program', (t) => { t.rows[0][1].text = 'ee'; });
    await typeIn(1, 1, '88');
    expect(textsOf(raw())).toEqual([START[0], ['Toluene', '88'], ...START.slice(2), ['Substrate', 'ee'], ...START.slice(1)]);
    expect(flashes).toEqual(['This table was also changed in the project’s folder. Another program saved it, so its rows can’t be matched to yours: the file’s table was added below yours. Delete the rows you don’t need.']);
  });

  it('does a command to the cells it was given for, wherever they are once what was typed is saved', async () => {
    for (const cmd of ['del-rows', 'row-below', 'align-right', 'shade']) {
      const { e, other, type, raw } = await shown();
      await other('in Chemweave', addFuran);
      type(2, 1, '75');
      await (cmd === 'shade' ? e.shade('#00ff00') : e.command(cmd));
      const names = textsOf(raw()).map((r) => r[0]), benzene = raw().rows.find((r: any[]) => r[0].text === 'Benzene');
      if (cmd === 'del-rows') expect(names).toEqual(['Substrate', 'Furan', 'Toluene', 'Anisole']);
      if (cmd === 'row-below') expect(names).toEqual(['Substrate', 'Furan', 'Toluene', 'Benzene', '', 'Anisole']);
      if (cmd === 'align-right') expect(raw().rows.map((r: any[]) => r[1].align)).toEqual([undefined, undefined, undefined, 'right', undefined]);
      if (cmd === 'shade') expect(raw().rows.map((r: any[]) => r[1].chemweave_format?.fill)).toEqual([undefined, undefined, undefined, '#00ff00', undefined]);
      if (cmd !== 'del-rows') expect(benzene[1].text).toBe('75');
    }
  });

  it('deletes no other row when the one to delete was deleted there', async () => {
    const { e, other, box, type, raw } = await shown();
    await other('in Chemweave', (t) => { deleteRow(t, 2); });
    type(1, 1, '88');
    box(2, 0).dispatchEvent(new Event('focus'));
    await e.command('del-rows');
    expect(textsOf(raw())).toEqual([START[0], ['Toluene', '88'], START[3]]);
  });

  it('puts what was pasted where it was pasted, when rows came meanwhile', async () => {
    let give = (_: unknown): void => {};
    const { e, other, typeIn, box, raw } = await shown(START, { readClipboard: () => new Promise((ok) => { give = ok; }) });
    box(2, 1).dispatchEvent(new Event('focus'));
    const paste = e.command('paste-picture');
    await other('in Chemweave', addFuran);
    await typeIn(3, 1, '93');
    give({ kind: 'table', rows: [[{ runs: [{ text: '70' }] }]] });
    await paste;
    expect(textsOf(raw())).toEqual([START[0], ['Furan', '55'], START[1], ['Benzene', '70'], ['Anisole', '93']]);
  });

  it('puts plain text pasted in a cell in that cell, when another box has the keys once the clipboard is read', async () => {
    let give = (_: unknown): void => {};
    const { box } = await shown(START, { readClipboard: () => new Promise((ok) => { give = ok; }), stopPainting: () => {} });
    const into: (Element | null)[] = [], had = document.execCommand;
    document.execCommand = () => { into.push(document.activeElement); return true; };
    try {
      box(2, 1).focus();
      // (text that may be a drawing: read before it is known to be plain)
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.assign(paste, { clipboardData: { getData: (t: string) => (t === 'text/plain' ? '<?xml is how it starts' : ''), files: [], types: ['text/plain'] } });
      box(2, 1).dispatchEvent(paste);
      box(1, 0).focus();
      give({ kind: 'text', text: '' });
      await new Promise((r) => setTimeout(r, 20));
      expect(into).toEqual([box(2, 1)]);
      // (and the keys go back to the box that had them)
      expect(document.activeElement).toBe(box(1, 0));
    } finally { document.execCommand = had; }
  });

  it('keeps a label and footnotes that were typed there', async () => {
    const { e, other, typeIn, raw } = await shown();
    await other('in Chemweave', (t) => { t.label = 'S9'; t.footnotes = ['a) Theirs']; });
    await typeIn(1, 1, '88'); await e.commit(); await e.settled();
    expect([raw().label, raw().footnotes, raw().rows[1][1].text]).toEqual(['S9', ['a) Theirs'], '88']);
    expect((e.el.querySelector('.si-label-input') as HTMLInputElement).value).toBe('S9');
    expect(e.el.querySelector('.si-tnotes .si-rich')!.textContent).toBe('a) Theirs');
  });

  it('says so when footnotes typed there were replaced by the ones typed here', async () => {
    const { e, other, raw, flashes } = await shown();
    await other('in Chemweave', (t) => { t.footnotes = ['a) Theirs']; });
    const b = e.el.querySelector<HTMLElement>('.si-tnotes .si-rich')!;
    b.dispatchEvent(new Event('focus')); b.textContent = 'a) Mine'; b.dispatchEvent(new Event('input', { bubbles: true })); await e.commit(); await e.settled();
    expect(raw().footnotes).toEqual(['a) Mine']);
    expect(flashes.at(-1)).toContain('in place of other footnotes');
  });

  /** The caret in a cell, after `n` characters. */
  const caret = (b: HTMLElement, n: number): void => { b.focus(); const t = document.createTreeWalker(b, NodeFilter.SHOW_TEXT).nextNode()!; getSelection()!.setPosition(t, n); };
  const typedIn = (e: SiTableEditor): number[] | null => { const td = document.activeElement?.closest('td'); return td && e.el.contains(td) ? [Number(td.dataset.r), Number(td.dataset.c)] : null; };

  it('has rows added there once, when a save failed on the way', async () => {
    const { e, p, other, typeIn, raw, flashes } = await shown();
    await other('in Chemweave', (t) => { addFuran(t); t.footnotes = ['a) Theirs']; });
    const write = p.folder.writeText.bind(p.folder);
    p.folder.writeText = async () => { throw new Error('disk full'); };
    await typeIn(1, 1, '88');
    expect(flashes.at(-1)).toContain('disk full');
    p.folder.writeText = write;
    await typeIn(4, 1, '93');
    expect(textsOf(raw())).toEqual([START[0], ['Furan', '55'], ['Toluene', '88'], START[2], ['Anisole', '93']]);
    expect(e.el.querySelector('.si-tnotes .si-rich')!.textContent).toBe('a) Theirs');
  });

  it('keeps the rows that came from the file when a command could not be saved', async () => {
    const { e, p, other, box, raw } = await shown();
    await other('in Chemweave', addFuran);
    const write = p.folder.writeText.bind(p.folder);
    p.folder.writeText = async () => { throw new Error('disk full'); };
    box(2, 0).dispatchEvent(new Event('focus'));
    await e.command('row-below');
    p.folder.writeText = write;
    expect(e.el.querySelectorAll('tr')).toHaveLength(5);
    await e.command('align-right');
    expect(textsOf(raw())).toEqual([START[0], ['Furan', '55'], ...START.slice(1)]);
  });

  it('types on in the cell it was in, not the first one selected', async () => {
    const { e, other, box, type, sel } = await shown();
    await other('in Chemweave', addFuran);
    type(2, 1, '75'); caret(box(2, 1), 1);
    (e as unknown as { sel: object }).sel = { r: 0, c: 0, rows: 4, cols: 2 };
    await e.commit(); await e.settled();
    expect(typedIn(e)).toEqual([3, 1]);
    expect(getSelection()!.focusOffset).toBe(1);
    expect(sel()).toMatchObject({ r: 0, c: 0, rows: 5, cols: 2 });
  });

  it('types in no other row when the one it was in was deleted there', async () => {
    const { e, other, box, type } = await shown();
    await other('in Chemweave', (t) => { deleteRow(t, 2); });
    type(1, 1, '88');
    caret(box(2, 0), 3);
    await e.commit(); await e.settled();
    expect(e.el.querySelectorAll('tr')).toHaveLength(3);
    expect(typedIn(e)).toBeNull();
  });

  it('keeps how the whole table looks as it was changed there, when one cell is shaded after', async () => {
    const { e, other, type, raw } = await shown();
    await other('in Chemweave', (t) => { t.chemweave_format = { pad: { top: 2, bottom: 2, left: 20, right: 6 } }; });
    type(1, 1, '88');
    const saving = e.commit();
    e.tableData();
    await saving; await e.settled();
    await e.shade('#00ff00');
    expect(raw().chemweave_format).toEqual({ pad: { top: 2, bottom: 2, left: 20, right: 6 } });
  });

  it('puts the selection in a box’s text back where it was, past formatting and mentions', () => {
    const box = document.createElement('div');
    const draw = (): void => { box.innerHTML = '<div>H<sub>2</sub>O and <span data-ref="mention:c-1" contenteditable="false">2b</span> dry</div><div>next line</div>'; };
    document.body.replaceChildren(box);
    const sel = getSelection()!, part = (x: string): Node => (x === 'dry' ? box.children[0].lastChild! : x === 'next' ? box.children[1].firstChild! : box);
    for (const [a, i, b, j] of [['dry', 2, 'dry', 2], ['dry', 1, 'next', 4], ['box', 0, 'box', 2]] as const) {
      draw(); sel.setBaseAndExtent(part(a), i, part(b), j);
      const text = sel.toString(), had = selectionIn(box)!;
      draw(); selectIn(box, had);
      expect([sel.toString(), selectionIn(box)]).toEqual([text, had]);
    }
  });

  it('keeps a space that was just typed there to type after', () => {
    // (a browser drops a plain space at a line's end at the next letter: "methyl " and "ester" made "methylester")
    const box = new SiRichBox('methyl ', { label: () => '', changed: () => {} }, false);
    document.body.replaceChildren(box.el);
    selectIn(box.el, [[0, 7], [0, 7]]);
    expect([box.el.textContent, box.text]).toEqual(['methyl\u00a0', 'methyl ']);
  });
});
