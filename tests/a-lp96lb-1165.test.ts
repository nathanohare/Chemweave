// @vitest-environment jsdom
//
// Batch 1165, the spreadsheet's engine and screens: Find with subscripts, a pending Cut, notes from
// names, a query's questions, a blank drawing in a structure filter, links from formulas, spilled
// blocks given to FIELDVALUE and DUPLICATE. Every file is built here; properties are stand-ins.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetQueries } from '../src/ui/sheet-query-ui';
import type { MolProps } from '../src/sheet/properties';

const files = vi.hoisted(() => ({ next: [] as { name: string; bytes: Uint8Array }[] }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  openBytesDialog: async () => {
    const f = files.next.shift();
    return f ? { name: f.name, bytes: f.bytes, ref: { kind: 'none' } } : null;
  },
}));

import { Doc } from '../src/model';
import { Workbook, makeStructure } from '../src/sheet/workbook';
import { findCells, replaceIn } from '../src/sheet/data-tools';
import { parseFormula } from '../src/sheet/formula';
import { evaluateArg, type EvalHost } from '../src/sheet/evaluate';
import { rowsOf } from '../src/sheet/args';
import { SheetChem } from '../src/sheet/sheet-chem';
import { rememberFile } from '../src/ui/sheet-query-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { DocSiUI, type DocSiHost } from '../src/ui/doc-si';
import * as links from '../src/links';
import { rig, stubBrowser } from './review-batch12-harness';

// (each test builds the whole spreadsheet window: slow on a busy machine)
vi.setConfig({ testTimeout: 60000 });

const R = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (done: () => boolean) => { for (let i = 0; i < 200 && !done(); i++) await wait(5); };

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

/** One drawn carbon, at x. */
function carbon(x = 0) {
  const d = new Doc();
  d.edit('Draw', () => d.addAtom(x, 0));
  return d.contents();
}

describe('Find and Replace with subscripts', () => {
  it('finds H₂O by H2O, and H2O by H₂O', () => {
    const wb = new Workbook();
    wb.edit('Type', () => { wb.sheet.setInput(0, 0, 'H₂O'); wb.sheet.setInput(1, 0, 'dry H2O'); wb.sheet.setInput(2, 0, 'HO'); });
    const both = [{ r: 0, c: 0 }, { r: 1, c: 0 }];
    expect(findCells(wb.sheet, { text: 'h2o' })).toEqual(both);
    expect(findCells(wb.sheet, { text: 'H₂O' })).toEqual(both);
    expect(findCells(wb.sheet, { text: 'H2O', whole: true })).toEqual([{ r: 0, c: 0 }]);
  });
  it('replaces only what was found, and leaves other subscripts as they are', () => {
    expect(replaceIn('H₂O and CO₂', { text: 'H2O' }, 'water')).toBe('water and CO₂');
    expect(replaceIn('CO₂, H₂O, H2O', { text: 'H?O' }, 'water')).toBe('CO₂, water, water');
    expect(replaceIn('CO₂ in H₂O', { text: 'h2*' }, 'water')).toBe('CO₂ in water');
  });
  it('a superscript is no plain digit: 2 does not find m²', () => {
    const wb = new Workbook();
    wb.edit('Type', () => wb.sheet.setInput(0, 0, 'm²'));
    expect(findCells(wb.sheet, { text: 'm2' })).toEqual([]);
    expect(replaceIn('m² × 2', { text: '2' }, '3')).toBe('m² × 3');
  });
});

describe('a blank drawing in a substructure filter', () => {
  it('is a plain miss, while a structure that cannot be read is still neither', async () => {
    const q = carbon(), blank = makeStructure(new Doc().contents()), bad = makeStructure(carbon(10));
    const chem = new SheetChem({ ready: true, props: async () => [], substructure: async (_q: string, m: string[]) => ({ results: m.map(() => true) }) },
      (c) => (!c.atoms.length ? { molblock: null, problem: 'There is no structure in this cell' } : c.atoms[0].x === 10 ? { molblock: null, problem: 'Not readable' } : { molblock: 'part' }));
    chem.substructure(blank, q);
    chem.substructure(bad, q);
    await chem.settled();
    expect(chem.substructure(blank, q)).toBe(false);
    expect(chem.substructure(bad, q)).toBeNull();
    expect(chem.substructureError(q)).toBe('Not readable');
  });
});

describe('Check Against SI', () => {
  it('waits for what was typed last in the SI project before reading it', async () => {
    const order: string[] = [];
    const link = { path: '/files/Example.chemsi' };
    let saved = false;
    const si = {
      open: () => [link],
      saved: async () => { await wait(5); saved = true; order.push('saved'); },
      reread: async () => { order.push('reread'); },
      view: async () => { order.push(saved ? 'view with the typing' : 'view without it'); return null; },
    };
    const ui = new DocSiUI({ file: () => ({ t: { siLink: link } }), si: () => si, flash: () => undefined, focus: () => undefined } as unknown as DocSiHost);
    await ui.check();
    expect(order).toEqual(['saved', 'reread', 'view with the typing']);
  });
});

describe('in the spreadsheet window', () => {
  beforeEach(stubBrowser);
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    ToolWindow.open?.close();
    document.body.replaceChildren();
    files.next = [];
  });

  /** A sheet with 3, 1, 2 in column A, A1 cut. */
  async function cutA1() {
    let held: { own?: string; text?: string } = {};
    const got = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; }, readCells: async () => held });
    const { mode, wb } = got, s = wb.sheet;
    wb.edit('Type', () => ['3', '1', '2'].forEach((v, r) => s.setInput(r, 0, v)));
    mode.view.select(R(0, 0, 0, 0), { r: 0, c: 0 });
    await mode.copy(true);
    expect(mode.view.copied).not.toBeNull();
    const pasteC1 = async () => { mode.view.select(R(0, 2, 0, 2), { r: 0, c: 2 }); await mode.paste(null); };
    return { ...got, s, pasteC1, column: () => [0, 1, 2].map((r) => s.cell(r, 0)?.input) };
  }

  it('a pending Cut ends when the sheet is sorted, so Paste moves no other cell', async () => {
    const { mode, s, priv, pasteC1, column } = await cutA1();
    mode.view.select(R(0, 0, 2, 0), { r: 0, c: 0 });
    await priv.sort(false);
    expect(column()).toEqual(['1', '2', '3']);
    expect(mode.view.copied).toBeNull();
    await pasteC1();
    expect(column()).toEqual(['1', '2', '3']);
    expect(s.cell(0, 2)?.input).toBe('3');
  });
  it('a pending Cut ends with rows deleted, and with Undo', async () => {
    const del = await cutA1();
    del.wb.edit('Delete', () => del.s.deleteRows(0));
    await del.pasteC1();
    expect(del.column()).toEqual(['1', '2', undefined]);
    const undo = await cutA1();
    undo.wb.undo();
    undo.wb.redo();
    undo.wb.edit('Type', () => undo.s.setInput(0, 0, '7'));
    await undo.pasteC1();
    expect(undo.column()).toEqual(['7', '1', '2']);
    // (and says that it copied)
    expect(undo.flashes.at(-1)).toContain('copied here, not moved');
  });
  it('a pending Cut stays through a change elsewhere: a new sheet, a wider column, another cell made bold, SMILES pasted beside it', async () => {
    const changes: ((g: Awaited<ReturnType<typeof cutA1>>) => void)[] = [
      (g) => g.wb.edit('New Sheet', () => { g.wb.addSheet(); }),
      (g) => g.wb.edit('Column Width', () => g.s.setColWidth(0, 200)),
      (g) => g.wb.edit('Bold', () => g.s.patchStyle(R(1, 1, 1, 1), { bold: true })),
      (g) => { g.wb.edit('Type', () => g.s.setInput(0, 1, 'x')); g.wb.undo(); },
    ];
    for (const change of changes) {
      const g = await cutA1();
      change(g);
      await g.pasteC1();
      expect(g.column()).toEqual([undefined, '1', '2']);
      expect(g.s.cell(0, 2)?.input).toBe('3');
    }
  });
  it('Escape in the formula bar and in the Name Box ends a pending Cut', async () => {
    for (const id of ['#sh-formula', '#sh-name']) {
      const { mode } = await cutA1();
      document.querySelector(id)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(mode.view.copied, id).toBeNull();
    }
  });
  it('a Cut with nothing changed since still moves its cells', async () => {
    const { s, pasteC1, column } = await cutA1();
    await pasteC1();
    expect(column()).toEqual([undefined, '1', '2']);
    expect(s.cell(0, 2)?.input).toBe('3');
  });
  it('text pasted from elsewhere clear of the cut cells leaves the Cut pending, and over them ends it', async () => {
    for (const over of [false, true]) {
      let board: { text: string; own?: string; copyId?: string } = { text: '' };
      const { mode, wb } = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { board = { own, text }; }, readCells: async () => board });
      wb.edit('Type', () => wb.sheet.setInput(0, 0, '3'));
      mode.view.select(R(0, 0, 0, 0), { r: 0, c: 0 });
      await mode.copy(true);
      board = { text: 'other' };
      const at = over ? 0 : 3;
      mode.view.select(R(0, at, 0, at), { r: 0, c: at });
      await mode.paste(null);
      expect(wb.sheet.cell(0, at)?.input).toBe('other');
      expect(mode.view.copied === null).toBe(over);
    }
  });
  it('Escape outside the grid ends a pending Cut', async () => {
    const { mode, pasteC1, column } = await cutA1();
    mode.escapeCopy();
    expect(mode.view.copied).toBeNull();
    await pasteC1();
    expect(column()).toEqual(['3', '1', '2']);
  });

  it('Structure from Name says which cells each note is about, and not every note of a long column', async () => {
    const { mode, wb, priv, flashes } = rig(['Sheet1'], { toStructure: async (t: string) => ({ contents: carbon(), notes: t.startsWith('flat') ? ['Laid flat.'] : [`Note on ${t}.`] }) });
    const type = (names: string[]) => {
      wb.edit('Type', () => names.forEach((n, r) => wb.sheet.setInput(r, 0, n)));
      mode.view.select(R(0, 0, names.length - 1, 0), { r: 0, c: 0 });
    };
    type(['flat a', 'one', 'flat b']);
    await priv.structureFromName();
    expect(flashes.at(-1)).toContain('A1, A3: Laid flat.');
    expect(flashes.at(-1)).toContain('A2: Note on one.');
    type(['flat a', 'flat b', 'flat c', 'flat d', 'flat e', 'one', 'two', 'three', 'four']);
    await priv.structureFromName();
    expect(flashes.at(-1)).toContain('A1, A2, A3, A4 and 1 more: Laid flat.');
    expect(flashes.at(-1)).toContain('2 more notes are not shown.');
    expect(flashes.at(-1)).not.toContain('Note on four.');
  });

  it('Refresh asks to Remove rows of columns added by hand, as Load does', async () => {
    const { wb, priv } = rig();
    const queries = priv.queries as SheetQueries;
    const bytes = (t: string) => new TextEncoder().encode(t);
    files.next.push({ name: 'a.csv', bytes: bytes('Entry,Yield\n1,10\n2,20\n') });
    await queries.fromText();
    ToolWindow.open!.d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await until(() => wb.sheets.some((x) => x.tables.length));
    const sheet = wb.sheets.find((x) => x.tables.length)!, t = sheet.tables[0];
    // a column typed beside the query's own, taken into the table
    wb.edit('Notes', () => {
      sheet.setTables([{ ...t, range: { ...t.range, c2: t.range.c2 + 1 } }]);
      ['Notes', 'first', 'second'].forEach((v, i) => sheet.setInput(t.range.r1 + i, t.range.c2 + 1, v));
    });
    rememberFile(wb, wb.queries[0].id, 'a.csv', bytes('Entry,Yield\n1,10\n'));
    const done = queries.refresh(wb.queries[0]);
    const question = () => [...document.querySelectorAll('dialog')].find((d) => d.querySelector('h2')?.textContent === 'Remove extra rows?');
    await until(() => !!question());
    const ask = question()!;
    const names = [...ask.querySelectorAll('button')].map((b) => b.textContent);
    expect(names).toContain('Remove');
    expect(names).not.toContain('Refresh');
    [...ask.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    await done;
    expect(sheet.cell(t.range.r1 + 2, t.range.c2 + 1)?.input).toBe('second');
  });

  it('works out a HYPERLINK formula\'s address once while the pointer moves over its cell, and again when it changes', () => {
    const { mode, wb } = rig(), s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'https://example.org/first'); s.setInput(0, 1, '=HYPERLINK(A1,"Open")'); });
    const read = vi.spyOn(wb, 'formulaAt');
    for (let i = 0; i < 5; i++) expect(mode.view.linkOf(0, 1)).toBe('https://example.org/first');
    expect(read).toHaveBeenCalledTimes(1);
    wb.edit('Type', () => s.setInput(0, 0, 'https://example.org/second'));
    expect(mode.view.linkOf(0, 1)).toBe('https://example.org/second');
    wb.edit('Type', () => s.setInput(0, 1, '=HYPERLINK("https://example.org/third")'));
    expect(mode.view.linkOf(0, 1)).toBe(links.normalizeLink('https://example.org/third'));
  });
});

describe('a spilled block given to the chemistry functions', () => {
  // (made-up properties: only which cell is found matters)
  const mol = (smiles: string): MolProps => ({ formula: '', mw: 0, exact: 0, charge: 0, smiles, inchikey: `KEY-${smiles}`, clogp: null, tpsa: 0, hbd: 0, hba: 0, rotb: 0 });
  it('DUPLICATE(x, A1#) looks in every cell of the spill', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.chem = { structure: () => null, smiles: (t) => mol(t) };
    wb.edit('Type', () => {
      ['CC', 'CCC', 'CCO'].forEach((v, r) => s.setInput(r, 0, v));
      s.setInput(0, 2, '=A1:A3');
      s.setInput(0, 4, 'CCO');
      s.setInput(0, 5, '=DUPLICATE(E1,C1#)');
    });
    expect(s.value(2, 2)).toBe('CCO');
    expect(s.value(0, 5)).toBe('C3');
  });
  it('FIELDVALUE(A1#, field) gives the field of every cell of the spill', () => {
    const host = {
      value: () => 1, block: () => [[1], [1]], hasSheet: () => true, molecule: () => null,
      spill: () => R(0, 0, 1, 0), field: (_s: unknown, row: number) => `record ${row + 1}`,
    } as unknown as EvalHost;
    expect(rowsOf(evaluateArg(parseFormula('=FIELDVALUE(A1#,"Name")'), host))).toEqual([['record 1'], ['record 2']]);
  });
});
