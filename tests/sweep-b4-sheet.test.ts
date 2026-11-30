// @vitest-environment jsdom
//
// Bug sweep, batch 4: spreadsheet engine and screens. Each test failed before its fix.
// Chemistry values come from published sources named beside them.

import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Workbook } from '../src/sheet/workbook';
import { newTable } from '../src/sheet/table-styles';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import type { SheetView } from '../src/ui/sheet-view';

/** A drawing of three atoms in a chain. */
function chain(): ReturnType<Doc['contents']> {
  const d = new Doc();
  d.edit('draw', () => {
    const a = d.addAtom(0, 0), b = d.addAtom(14.4, 0);
    d.addBond(a.id, b.id);
  });
  return d.contents();
}

describe('Totals row and drawn structures', () => {
  function table() {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    const flashes: string[] = [];
    wb.edit('t', () => { for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) s.setInput(r, c, r === 0 ? `H${c}` : String(r * 10 + c)); });
    wb.edit('table', () => s.setTables([newTable({ r1: 0, c1: 0, r2: 4, c2: 2 }, [])]));
    const view = { wb, get sheet() { return wb.sheet; } };
    const host = { view: view as unknown as SheetView, edit: (l: string, fn: (x: typeof s) => void) => wb.edit(l, () => fn(wb.sheet)), flash: (m: string) => { flashes.push(m); } };
    return { wb, s, flashes, fmt: new SheetFormatting(host as never) };
  }

  it('does not write the totals over a drawing in the row under the table', () => {
    const { wb, s, fmt } = table();
    wb.edit('draw', () => s.setStructure(5, 0, chain()));
    const id = s.cell(5, 0)!.structure!.id;
    fmt.toggleTotals(s.tables[0]);
    // The drawing moved down with a whole new row instead of being overwritten.
    expect(s.cell(5, 0)?.input).toBe('Total');
    expect(s.cell(6, 0)?.structure?.id).toBe(id);
  });

  it('says there is no room when a drawing is under the table and cells sit beside it', () => {
    const { wb, s, fmt, flashes } = table();
    wb.edit('draw', () => { s.setStructure(5, 1, chain()); s.setInput(7, 4, 'beside'); });
    fmt.toggleTotals(s.tables[0]);
    expect(flashes.join(' ')).toContain('totals row has no room');
    expect(s.cell(5, 1)?.structure).toBeTruthy();
    expect(s.tables[0].totals).toBeFalsy();
  });
});

import { criterion } from '../src/sheet/fn-criteria';
import { CellError } from '../src/sheet/values';

describe('Criteria starting with #', () => {
  it('matches text such as #101, and still matches error codes', () => {
    const t = criterion('#101');
    expect(t('#101')).toBe(true);
    expect(t('#102')).toBe(false);
    expect(criterion('<>#101')('#101')).toBe(false);
    expect(criterion('#N/A')(new CellError('#N/A'))).toBe(true);
    expect(criterion('#N/A')('#101')).toBe(false);
    expect(criterion('#*')('#7')).toBe(true);
  });
});

import { solve, type Problem } from '../src/sheet/solver';

/** A one-variable problem: minimise f(x) with limits g(x) (each g ≤ 0). */
function oneVar(f: (x: number) => number, g: ((x: number) => number)[], over: Partial<Problem> = {}): Problem {
  return {
    n: 1, x0: [0], lower: [0], upper: [100], integer: [false], allDifferent: [],
    limits: g.map(() => ({ rel: '<=' as const })),
    evaluate: (x) => ({ f: f(x[0]), g: g.map((h) => h(x[0])) }),
    precision: 1e-6, intTolerance: 0.01, convergence: 1e-4, deadline: Date.now() + 5000, maxEvaluations: 100000, population: 100, seed: 1,
    ...over,
  };
}

describe('Solver finiteness and feasibility', () => {
  it('Simplex LP reports an error when the model gives NaN at the linearity probe, not a solution', () => {
    // linear at the start and at the unit step, NaN further out
    const r = solve(oneVar((x) => (x > 1.5 ? NaN : x), []), 'simplex');
    expect(r.status).toBe('error');
  });

  it('a whole-number answer that breaks a limit once rounded is not reported as a solution', () => {
    // minimise x, x a whole number, where the limit holds at any fraction but at a whole number only from 3 up:
    // the relaxed answer sits just above 0 and rounds to 0, which breaks the limit
    const g = (x: number) => (Number.isInteger(x) ? (x >= 3 ? -1 : 1) : -1);
    const r = solve(oneVar((x) => x, [g], { integer: [true], x0: [5] }), 'grg');
    expect(r.status === 'optimal' ? g(r.x[0]) <= 0 : true).toBe(true);
    expect(r.x[0]).toBe(3);
  });

  it('an unfinished answer with NaN variables is not feasible', async () => {
    const { violation } = await import('../src/sheet/solver');
    expect(violation(oneVar((x) => x, []), [NaN], [])).toBe(Infinity);
  });
});

import { SheetNotes } from '../src/ui/sheet-notes-ui';

describe('A note being typed in', () => {
  it('is not saved onto another sheet shown since', () => {
    const wb = new Workbook(['One', 'Two']);
    const [one, two] = wb.sheets;
    wb.edit('note', () => one.setNote(0, 0, { kind: 'note', author: 'Researcher', date: '', text: 'abc  ' } as never));
    const view = {
      get sheet() { return wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } },
      screenRect: () => new DOMRect(10, 10, 60, 20), reveal() {}, commitEdit() {}, focus() {}, refresh() {}, selectCell() {},
    };
    const notes = new SheetNotes({ view: view as unknown as SheetView, edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), flash() {}, askName: async () => true });
    notes.edit();
    const box = document.querySelector<HTMLElement>('.sh-note-rich')!;
    expect(box).toBeTruthy();
    wb.active = 1; // another sheet comes to the front while the note is open
    box.dispatchEvent(new Event('blur'));
    expect(two.noteAt(0, 0)).toBeUndefined();
    document.body.replaceChildren();
  });
});

import { SheetAnalysis } from '../src/ui/sheet-analysis-ui';

describe('Tool windows stay with their workbook', () => {
  it('Solver does not act on another workbook shown since it opened', async () => {
    const mine = new Workbook(['Sheet1']);
    const other = new Workbook(['Sheet1']);
    const view = { wb: mine, get sheet() { return this.wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } }, place: () => undefined, refresh() {}, focus() {} };
    // (jsdom has no dialog.show)
    HTMLDialogElement.prototype.show ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    const analysis = new SheetAnalysis({ view: view as unknown as SheetView, edit() {}, flash() {} });
    analysis.solverWindow();
    const form = document.querySelector<HTMLFormElement>('.tool-window form')!;
    const refs = form.querySelectorAll<HTMLInputElement>('input[type=text], input:not([type])');
    refs[0].value = 'A3'; refs[1].value = 'A1';
    view.wb = other; // another workbook comes to the front while the window stays open
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 80));
    const msg = document.querySelector('.tool-error')?.textContent ?? '';
    expect(msg).toContain('another workbook');
    document.body.replaceChildren();
  });
});

import { SheetCompounds } from '../src/ui/sheet-compound-ui';

const lookup = vi.hoisted(() => ({ release: null as null | (() => void) }));
vi.mock('../src/chem/pubchem', async (orig) => ({
  ...(await orig<typeof import('../src/chem/pubchem')>()),
  pubchemCard: () => new Promise((r) => { lookup.release = () => r({ cid: 702, name: 'x', fields: { Name: 'ethanol' } }); }),
}));

describe('A PubChem look-up that is still running', () => {
  it('does not put its card on a drawing that replaced the one looked up', async () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.chem = { structure: () => ({ smiles: 'CCO', formula: 'C2H6O' }) } as never;
    wb.edit('draw', () => s.setStructure(0, 0, chain()));
    const view = { wb, get sheet() { return wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } } };
    const flashes: string[] = [];
    const ui = new SheetCompounds({
      view: view as unknown as SheetView, flash: (m) => { flashes.push(m); },
      edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), editSheet: (sh, l, fn) => { wb.edit(l, () => fn(sh)); return true; },
    });
    const done = ui.convert(false);
    // while PubChem is asked, the drawing is replaced by another
    wb.edit('redraw', () => s.setStructure(0, 0, chain()));
    lookup.release!();
    await done;
    expect(s.cell(0, 0)?.compound).toBeUndefined();
  });
});
