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

  it('Simplex LP with a whole-number variable does not hand back a rounded answer that breaks a limit', () => {
    // maximise x (x whole, 0..100) with 1000 x <= 1999.9996: the relaxed answer 1.9999996 is within 1e-6 of 2,
    // but x = 2 gives 2000 > 1999.9996, so the answer is 1
    const r = solve(oneVar((x) => -x, [(x) => 1000 * x - 1999.9996], { integer: [true] }), 'simplex');
    expect(r.status).toBe('optimal');
    expect(r.x[0]).toBe(1);
  });

  it('an unfinished answer with NaN variables is not feasible', async () => {
    const { violation } = await import('../src/sheet/solver');
    expect(violation(oneVar((x) => x, []), [NaN], [])).toBe(Infinity);
  });
});

import { SheetNotes } from '../src/ui/sheet-notes-ui';

describe('A note being typed in', () => {
  it('is saved on its own sheet, not on another sheet shown since', () => {
    const wb = new Workbook(['One', 'Two']);
    const [one, two] = wb.sheets;
    wb.edit('note', () => one.setNote(0, 0, { kind: 'note', author: 'Researcher', date: '', text: 'abc  ' } as never));
    const view = {
      wb, get sheet() { return wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } }, place: () => undefined,
      screenRect: () => new DOMRect(10, 10, 60, 20), reveal() {}, commitEdit() {}, focus() {}, refresh() {}, selectCell() {},
    };
    const notes = new SheetNotes({ view: view as unknown as SheetView, edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), flash() {}, askName: async () => true });
    notes.edit();
    const box = document.querySelector<HTMLElement>('.sh-note-rich')!;
    expect(box).toBeTruthy();
    wb.active = 1; // another sheet comes to the front while the note is open
    box.dispatchEvent(new Event('blur'));
    expect(two.noteAt(0, 0)).toBeUndefined();
    // what was typed is kept on the sheet it was typed on
    expect(one.noteAt(0, 0)?.text).toBe('abc');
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
    const analysis = new SheetAnalysis({ view: view as unknown as SheetView, edit() {}, editSheet: () => true, flash() {} });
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

import { readTime, limitText, passes, type Validation, type ValidationHost } from '../src/sheet/validation';

describe('Data validation', () => {
  const host = (calls: string[]): ValidationHost => ({ formulaAt: (f) => { calls.push(f); return 0.3; }, sheetNamed: () => undefined });
  const rule = (over: Partial<Validation>): Validation => ({ id: 1, ranges: [{ r1: 0, c1: 0, r2: 0, c2: 0 }], kind: 'decimal', ...over });

  it('turns away impossible times', () => {
    expect(readTime('01:00:60')).toBeNull();
    expect(readTime('12:00:99')).toBeNull();
    expect(readTime('25:00 AM')).toBeNull();
    expect(readTime('0:30 AM')).toBeCloseTo(30 / 1440, 12);
    expect(readTime('13:00 PM')).toBeNull();
    expect(readTime('12:30 AM')).toBeCloseTo(30 / 1440, 12);
    expect(readTime('1:30 PM')).toBeCloseTo(13.5 / 24, 12);
  });

  it('keeps the seconds of a time limit when it is shown', () => {
    expect(limitText('time', (1 * 3600 + 0 * 60 + 30) / 86400)).toBe('01:00:30');
    expect(limitText('time', 13.5 / 24)).toBe('13:30');
  });

  it('"equal to" compares to 15 significant figures, so =0.1+0.2 equals 0.3', () => {
    const v = rule({ op: 'equal', value1: '0.3' });
    expect(passes(v, 0.1 + 0.2, '0.3', {} as never, host([]), 0, 0)).toBe(true);
    expect(passes(rule({ op: 'notEqual', value1: '0.3' }), 0.1 + 0.2, '0.3', {} as never, host([]), 0, 0)).toBe(false);
    expect(passes(v, 0.31, '0.31', {} as never, host([]), 0, 0)).toBe(false);
  });

  it('every operator compares to 15 significant figures (0.1+0.2 is not above 0.3, and is within 0.3 to 0.3)', () => {
    const at = (op: Validation['op'], limit: string, value2?: string) => passes(rule({ op, value1: limit, ...(value2 ? { value2 } : {}) }), 0.1 + 0.2, String(0.1 + 0.2), {} as never, host([]), 0, 0);
    expect(at('greaterThan', '0.3')).toBe(false);
    expect(at('lessThanOrEqual', '0.3')).toBe(true);
    expect(at('greaterThanOrEqual', '0.3')).toBe(true);
    expect(at('between', '0.3', '0.3')).toBe(true);
    expect(at('notBetween', '0.3', '0.3')).toBe(false);
  });

  it('does not work out limit formulas for a value that is the wrong type or an error', () => {
    const calls: string[] = [];
    const v = rule({ kind: 'whole', op: 'between', value1: '=B1', value2: '=C1' });
    expect(passes(v, 'text', 'text', {} as never, host(calls), 0, 0)).toBe(false);
    expect(passes(v, new CellError('#N/A'), '#N/A', {} as never, host(calls), 0, 0)).toBe(false);
    expect(calls).toEqual([]);
    expect(passes(v, 5, '5', {} as never, host(calls), 0, 0)).toBe(false);
    expect(calls.length).toBe(2);
  });
});

describe('SUMIF with a one-cell sum range holding an error', () => {
  it('still lines the sum range up with the range tested', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, '0'); s.setInput(1, 0, '1'); s.setInput(2, 0, '0'); // A1:A3
      s.setInput(0, 1, '=1/0'); s.setInput(1, 1, '5'); s.setInput(2, 1, '7'); // B1:B3, an error in B1
      s.setInput(0, 3, '=SUMIF(A1:A3,">0",B1)');
      s.setInput(1, 3, '=SUMIF(A1:A3,"<1",B1)');
    });
    expect(s.value(0, 3)).toBe(5); // only B2 is added: the error in B1 is not
    expect((s.value(1, 3) as { code?: string }).code).toBe('#DIV/0!'); // B1 is added
  });
});

import { fitPoints } from '../src/sheet/fit';

describe('Trendline R²', () => {
  it('is not 1 for constant y values when a fixed intercept leaves residual error', () => {
    // y = 1 at x = 1 and 2, line forced through (0, 2): y = 2 + b x, best b = -1/5 -> residuals are not zero
    const fit = fitPoints('linear', [1, 2], [1, 1], 2)!;
    expect(fit.r2).toBe(0);
    // a free line through the same points is exact
    expect(fitPoints('linear', [1, 2], [1, 1])!.r2).toBe(1);
  });
});

import { textTable } from '../src/sheet/query';

describe('Get Data from text with another delimiter', () => {
  it('keeps a quoted line break inside its field', () => {
    const t = textTable('name|note\nA|"first line\nsecond line"\nB|plain\n', '|');
    expect(t.rows.length).toBe(3);
    expect(t.rows[1]).toEqual(['A', 'first line\nsecond line']);
    expect(t.rows[2]).toEqual(['B', 'plain']);
  });
});

import { runSteps, type QTable } from '../src/sheet/query';

describe('Get Data steps', () => {
  const table = (cols: string[], types: QTable['types'], rows: QTable['rows']): QTable => ({ cols, types, rows });
  const keep = (t: QTable, step: object) => {
    const r = runSteps(t, [step as never]);
    if ('error' in r) throw new Error(r.error);
    return r.table.rows.map((x) => x[0]);
  };

  it('"does not equal 0" keeps blank cells', () => {
    const t = table(['n'], ['number'], [[0], [null], [5]]);
    expect(keep(t, { op: 'filter', col: 'n', test: 'notEquals', value: '0' })).toEqual([null, 5]);
  });

  it('words in a greater-than or less-than filter on a number column match no number', () => {
    const t = table(['n'], ['number'], [[1], [2]]);
    expect(keep(t, { op: 'filter', col: 'n', test: 'lt', value: 'abc' })).toEqual([]);
    expect(keep(t, { op: 'filter', col: 'n', test: 'gt', value: 'abc' })).toEqual([]);
    expect(keep(t, { op: 'filter', col: 'n', test: 'notEquals', value: 'abc' })).toEqual([1, 2]);
  });

  it('Split Column leaves an existing column named like a new one alone', () => {
    const t = table(['A', 'A.1'], ['text', 'text'], [['x-y', 'z']]);
    const r = runSteps(t, [{ op: 'split', col: 'A', by: '-', mode: 'each' } as never]);
    if ('error' in r) throw new Error(r.error);
    const cols = r.table.cols;
    expect(new Set(cols).size).toBe(cols.length);
    expect(cols).toContain('A.1');
    expect(r.table.rows[0].slice(-1)).toEqual(['z']);
  });
});

import { writeResult } from '../src/sheet/query-sheet';
import type { Query } from '../src/sheet/query';

describe('Refreshing a query into a sheet', () => {
  const q: Query = { id: 1, name: 'Screen', source: { kind: 'text', file: 'screen.csv', delimiter: 'auto' }, steps: [], table: null };

  it('a column that was a date and is now whole numbers no longer shows its numbers as dates', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const dated: QTable = { cols: ['Run', 'Day'], types: ['text', 'date'], rows: [['a', 46000], ['b', 46001]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, dated, null, q));
    expect(s.cell(1, 1)?.style?.numFmt).toBeTruthy();
    expect(got.formats).toEqual([{ col: 'Day', kind: 'date' }]);
    const own = s.tables.find((x) => x.id === got.table.id)!;
    const plain: QTable = { cols: ['Run', 'Day'], types: ['text', 'whole'], rows: [['a', 42], ['b', 43]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, plain, own, { ...q, formats: got.formats }));
    expect(s.cell(1, 1)?.style?.numFmt).toBeUndefined();
    expect(s.shownText(1, 1)).toBe('42');
  });

  it('a date format chosen by hand on a column of numbers stays through a refresh', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const plain: QTable = { cols: ['Run', 'Day'], types: ['text', 'whole'], rows: [['a', 42], ['b', 43]] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, plain, null, q));
    // the person formats the numbers as dates (any date format, here the same one a load uses)
    wb.edit('Format', () => s.patchStyle({ r1: 1, c1: 1, r2: 2, c2: 1 }, { numFmt: 'yyyy-mm-dd' }));
    const own = s.tables.find((x) => x.id === got.table.id)!;
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, plain, own, { ...q, formats: got.formats }));
    expect(s.cell(1, 1)?.style?.numFmt).toBe('yyyy-mm-dd');
  });

  it('an empty result keeps its placeholder header out of the columns a later refresh calls added by hand', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const empty: QTable = { cols: [], types: [], rows: [] };
    const got = wb.edit('Load', () => writeResult(s, { row: 0, col: 0 }, empty, null, q));
    expect(got.cols).toEqual(['Column1']);
  });
});

import { writePivot } from '../src/sheet/pivot-sheet';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';

describe('Refreshing a PivotTable over cells that held something', () => {
  it('leaves none of their old contents showing through blank report cells', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Data', () => {
      s.setInput(0, 0, 'Solvent'); s.setInput(0, 1, 'Run'); s.setInput(0, 2, 'Yield');
      s.setInput(1, 0, 'THF'); s.setInput(1, 1, 'a'); s.setInput(1, 2, '10');
      s.setInput(2, 0, 'DMF'); s.setInput(2, 1, 'b'); s.setInput(2, 2, '20');
      for (let r = 0; r < 12; r++) for (let c = 5; c < 12; c++) { s.setInput(r, c, 'old'); s.setNote(r, c, { kind: 'note', author: 'Researcher', date: '', text: 'mine' } as never); }
    });
    const pt: PivotTable = {
      id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$C$3', at: { row: 0, col: 5 }, rows: ['Solvent'], cols: ['Run'], values: [{ field: 'Yield', fn: 'sum' }],
      filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    let kept: PivotTable | string = '';
    wb.edit('Pivot', () => { kept = writePivot(s, pt); });
    expect(typeof kept).not.toBe('string');
    const R = (kept as PivotTable).last!;
    const old: string[] = [];
    for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) if (s.cell(r, c)?.input === 'old') old.push(`${r},${c}`);
    expect(old).toEqual([]);
    // a note on a cell the report grew over is not wiped without asking (the report is cells; notes are the person's)
    let notes = 0;
    for (let r = R.r1; r <= R.r2; r++) for (let c = R.c1; c <= R.c2; c++) if (s.noteAt(r, c)) notes++;
    expect(notes).toBeGreaterThan(0);
    // cells beside the report are not its business
    expect(s.cell(0, 11)?.input).toBe('old');
  });
});

import { type PivotTable as PT } from '../src/sheet/pivot';
import { pivotParts, readPivot } from '../src/io/xlsx-pivot';
import { reportOf } from '../src/sheet/pivot-sheet';
import { jsonTable } from '../src/sheet/query';
import { formatValue } from '../src/sheet/numfmt';
import { htmlTables } from '../src/sheet/query';

describe('Names that are also names of object methods', () => {
  it('a PivotTable filter field called toString lays out', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Data', () => {
      s.setInput(0, 0, 'toString'); s.setInput(0, 1, 'Yield');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, '1');
      s.setInput(2, 0, 'b'); s.setInput(2, 1, '2');
    });
    const pt: PT = {
      id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$B$3', at: { row: 5, col: 0 }, rows: [], cols: [], values: [{ field: 'Yield', fn: 'sum' }],
      filters: ['toString'], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    const rep = reportOf(wb, s, pt);
    expect(typeof rep).not.toBe('string');
    expect((rep as { cells: unknown[][] }).cells[0][1]).toBe('(All)');
  });

  it('an Excel PivotTable with a field called toString or __proto__ is written and read back', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Data', () => {
      s.setInput(0, 0, 'toString'); s.setInput(0, 1, '__proto__'); s.setInput(0, 2, 'Yield');
      s.setInput(1, 0, 'a'); s.setInput(1, 1, 'x'); s.setInput(1, 2, '1');
      s.setInput(2, 0, 'b'); s.setInput(2, 1, 'y'); s.setInput(2, 2, '2');
    });
    const hidden = JSON.parse('{"__proto__":["x"]}') as Record<string, string[]>;
    const pt: PT = {
      id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$C$3', at: { row: 5, col: 0 }, rows: ['toString'], cols: [], values: [{ field: 'Yield', fn: 'sum' }],
      filters: ['__proto__'], hidden, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    const parts = pivotParts(wb, s, pt, 1);
    if (!parts) throw new Error('not written');
    const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');
    const back = readPivot(parse(parts.table), parse(parts.cache('rId1')), 'Sheet1');
    expect(back?.rows).toEqual(['toString']);
    expect(back?.hidden['__proto__']).toEqual(['x']);
    // the field named toString has no hidden items
    expect(Object.keys(back?.hidden ?? {})).toEqual(['__proto__']);
  });

  it('a JSON path called constructor finds nothing instead of the constructor', () => {
    expect(() => jsonTable('{"a":[{"x":1}]}', 'constructor')).toThrow(/nothing at/);
  });

  it('a number format colour called constructor is not a colour', () => {
    expect(formatValue(5, '[constructor]0').text).toBe('5');
    expect(formatValue(5, '[constructor]0').color).toBeUndefined();
  });

  it('an HTML table column called __proto__ keeps its type', () => {
    const got = htmlTables('<table><tr><th>__proto__</th></tr><tr><td>5</td></tr><tr><td>6</td></tr></table>');
    expect(got[0].table.rows).toEqual([[5], [6]]);
  });
});

import { ionPeaks, isotopeValue } from '../src/sheet/isotopes';

describe('Isotope patterns', () => {
  it('for a very large molecule, M stays the lightest isotopologue when it is too small to keep', () => {
    // C3000+: the monoisotopic ion is 3000 x 12 u = 36000 u exactly (the unified atomic mass unit is defined by 12C),
    // and its abundance (0.9893^3000, about 1e-14 of the molecules) is far below the tallest peak's
    const got = ionPeaks({ formula: 'C3000+' }, '[M]+');
    if ('code' in got) throw new Error(got.detail);
    expect(got.peaks[0]).toBeUndefined();
    expect(got.peaks[1]!.mz).toBeGreaterThan(36000.5);
    expect(got.peaks[1]!.mz).toBeLessThan(36001.5);
    expect(isotopeValue('ISOMZ', { formula: 'C3000+' }, '[M]+', 0)).toBe('');
  });

  it('reads a dication formula written as FORMULA() writes it', () => {
    // C4H12N2 with a charge of 2+: two nitrogens, not 22 (average mass of N2 is about 28 u)
    const got = ionPeaks({ formula: 'C4H12N2 2+' }, '[M]');
    if ('code' in got) throw new Error(got.detail);
    // m/z of the M peak of C4H12N2(2+) = (4*12 + 12*1.00782503 + 2*14.0030740 - 2*0.00054858) / 2 = 44.04948 (NIST atomic masses)
    expect(got.peaks[0]!.mz).toBeCloseTo(44.04948, 4);
  });
});

import { hillFormula } from '../src/chem/formula';
import { listedPeaks, formulaWithCharge } from '../src/sheet/isotopes';

describe('Isotope labels and the peak list', () => {
  // NIST atomic masses: 12C 12 (exact), 13C 13.00335483507, 1H 1.00782503223, 16O 15.99491461957; electron 0.000548579909 u
  // [M+H]+ of C[13C]H6O = 12 + 13.00335483507 + 6 x 1.00782503223 + 15.99491461957 + 1.00782503223 - 0.000548579909
  const labeled = 48.0524961;

  it('a [13C] written in a formula is that isotope, not a natural carbon', () => {
    const got = ionPeaks({ formula: 'C[13C]H6O' }, '[M+H]+');
    if ('code' in got) throw new Error(got.detail);
    expect(got.peaks[0]!.mz).toBeCloseTo(labeled, 4);
  });

  it('a structure with a labeled atom (from its SMILES) gives the labeled pattern', () => {
    const mol = { formula: 'C2H6O', charge: 0, smiles: 'C[13CH2]O' } as never;
    const got = ionPeaks({ mol }, '[M+H]+');
    if ('code' in got) throw new Error(got.detail);
    expect(got.peaks[0]!.mz).toBeCloseTo(labeled, 4);
    // the unlabeled ethanol is a full unit lighter in its M peak
    const plain = ionPeaks({ mol: { formula: 'C2H6O', charge: 0, smiles: 'CCO' } as never }, '[M+H]+');
    if ('code' in plain) throw new Error(plain.detail);
    expect(plain.peaks[0]!.mz).toBeCloseTo(47.0491, 3);
  });

  it('FORMULA() writes a dication with a space, so its count of N is not misread', () => {
    // C4H12N2(2+), as the chemistry engine's formula writer gives it
    expect(hillFormula({ C: 4, H: 12, N: 2 }, 2)).toBe('C4H12N2 2+');
    expect(formulaWithCharge('C4H12N2 2+')?.counts.get('N')).toBe(2);
  });

  it('the peak list starts at the first peak of 0.5 % or more, keeping each peak\'s own number', () => {
    // Pt: Pt-190 is 0.012 % of platinum and the tallest, Pt-195, 33.78 % (NIST, "Atomic Weights and Isotopic Compositions"),
    // so M is below 0.5 % of the tallest and the list starts later; benzene's starts at M
    for (const [formula, atM] of [['Pt+', false], ['C6H6+', true]] as const) {
      const list = listedPeaks({ formula }, '[M]+', 0.5), got = ionPeaks({ formula }, '[M]+');
      if ('code' in list) throw new Error(list.detail);
      if ('code' in got) throw new Error(got.detail);
      const rel = Array.from(got.peaks, (p) => p?.rel ?? 0), tall = rel.flatMap((v, k) => (v >= 0.5 ? [k] : []));
      expect(list[0] === 0, formula).toBe(atM);
      // (every peak from the first of 0.5 % to the last one)
      expect([list[0], list.at(-1)], formula).toEqual([tall[0], tall.at(-1)]);
      expect(list, formula).toEqual(Array.from({ length: list.length }, (_, i) => list[0] + i));
    }
  });

  it('a pattern wider than 12 peaks lists the 12 round its tallest one', () => {
    // (C3000: M is far below 0.5 % of the tallest and more than 12 peaks are above it; the tallest is 100 % by definition,
    // IUPAC Gold Book, "base peak", doi:10.1351/goldbook.B00602)
    const list = listedPeaks({ formula: 'C3000+' }, '[M]+', 0.5), got = ionPeaks({ formula: 'C3000+' }, '[M]+');
    if ('code' in list) throw new Error(list.detail);
    if ('code' in got) throw new Error(got.detail);
    const rel = Array.from(got.peaks, (p) => p?.rel ?? 0), top = rel.indexOf(Math.max(...rel));
    expect(rel.filter((v) => v >= 0.5).length).toBeGreaterThan(12);
    expect(rel[top]).toBeCloseTo(100, 6);
    expect(list).toEqual(Array.from({ length: 12 }, (_, i) => list[0] + i));
    // (with peaks on both sides of it, all of them of 0.5 % or more)
    expect(top - list[0]).toBeGreaterThanOrEqual(4);
    expect(list.at(-1)! - top).toBeGreaterThanOrEqual(4);
    expect(list.every((k) => rel[k] >= 0.5)).toBe(true);
  });
});

import { hammettWhat, hammettValue } from '../src/sheet/hammett-fn';
import { H_ROW } from '../src/chem/hammett-match';
import { HAMMETT } from '../src/kb/hammett';

describe('HAMMETT', () => {
  it('reads "sp -" (a space before the minus) as σp⁻, not σp', () => {
    expect(hammettWhat('sp -')).toBe('spMinus');
    expect(hammettWhat('σ -')).toBe('spMinus');
    expect(hammettWhat('sp')).toBe('sp');
  });

  it('an unsubstituted ortho position adds nothing to σ, rather than #N/A', () => {
    // σp of NO2 is 0.78 (Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I)
    const no2 = HAMMETT.findIndex((h) => h.group === 'NO2');
    const got = hammettValue({ sites: [{ place: 'ortho', row: H_ROW, smiles: '' }, { place: 'para', row: no2, smiles: '[*][N+](=O)[O-]' }] }, 'sigma');
    expect(got).toBe(0.78);
  });
});

import { hammettSigma } from '../src/sheet/fn-chem';

describe('SIGMA', () => {
  it('reads t-Bu with an ASCII hyphen, and gives nothing for a position that is not one', () => {
    // Hansch, Leo & Taft, Chem. Rev. 1991, 91, 165, Table I: t-Bu has sigma-m = -0.10 and sigma-p = -0.20
    expect(hammettSigma('t-Bu', 'para')).toBe(-0.2);
    expect(hammettSigma('tBu', 'para')).toBe(-0.2);
    expect(hammettSigma('t-Bu', 'meta')).toBe(-0.1);
    expect(hammettSigma('H', 'ortho')).toBeNull();
    expect(hammettSigma('H', 'meta')).toBe(0);
  });
});

import { refMarks } from '../src/sheet/hammett-refs';

describe('Reference marks for Hammett columns', () => {
  const ringWith = (orders: number[]) => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const ring = Array.from({ length: 6 }, (_, i) => doc.addAtom(100 + Math.cos((i * Math.PI) / 3) * 14.4, 100 + Math.sin((i * Math.PI) / 3) * 14.4));
      ring.forEach((a, i) => doc.addBond(a.id, ring[(i + 1) % 6].id, orders[i]));
      const w = doc.addAtom(128.8, 100, 0, { attach: 'Wavy' });
      doc.addBond(ring[0].id, w.id);
    });
    return doc;
  };

  it('are drawn on a benzene ring but not on cyclohexane', () => {
    expect(refMarks(ringWith([1, 2, 1, 2, 1, 2]), 'wavy')).not.toBeNull();
    expect(refMarks(ringWith([1.5, 1.5, 1.5, 1.5, 1.5, 1.5]), 'wavy')).not.toBeNull();
    expect(refMarks(ringWith([1, 1, 1, 1, 1, 1]), 'wavy')).toBeNull();
    // a cyclohexa-1,3-diene is not aromatic (the chemistry engine HAMMETT asks does not read it so)
    expect(refMarks(ringWith([1, 2, 1, 2, 1, 1]), 'wavy')).toBeNull();
  });

  it('are drawn on a ring of naphthalene whichever way its double bonds are drawn', () => {
    // naphthalene's second Kekulé form: C1=C2, C3=C4, C4a=C5, C6=C7, C8=C8a, so ring A reads 2,1,2,1,1,1 round it
    const doc = new Doc();
    doc.edit('Draw', () => {
      const x = (i: number) => 100 + Math.cos((i * Math.PI) / 3) * 14.4, y = (i: number) => 100 + Math.sin((i * Math.PI) / 3) * 14.4;
      const A = Array.from({ length: 6 }, (_, i) => doc.addAtom(x(i), y(i)));       // C1, C2, C3, C4, C4a, C8a
      const B = [A[4], ...Array.from({ length: 4 }, (_, i) => doc.addAtom(160 + i * 10, 140 + (i % 2) * 8)), A[5]]; // C4a, C5, C6, C7, C8, C8a
      [[A[0], A[1], 2], [A[1], A[2], 1], [A[2], A[3], 2], [A[3], A[4], 1], [A[4], A[5], 1], [A[5], A[0], 1]].forEach(([p, q, o]) => doc.addBond((p as typeof A[0]).id, (q as typeof A[0]).id, o as number));
      [[B[0], B[1], 2], [B[1], B[2], 1], [B[2], B[3], 2], [B[3], B[4], 1], [B[4], B[5], 2]].forEach(([p, q, o]) => doc.addBond((p as typeof A[0]).id, (q as typeof A[0]).id, o as number));
      const w = doc.addAtom(128.8, 100, 0, { attach: 'Wavy' });
      doc.addBond(A[0].id, w.id);
    });
    expect(refMarks(doc, 'wavy')).not.toBeNull();
  });
});

describe('Worksheet functions', () => {
  const calc = (formulas: string[], cells: Record<string, string> = {}) => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      for (const [ref, v] of Object.entries(cells)) s.setInput(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65, v);
      formulas.forEach((f, i) => s.setInput(i, 5, f));
    });
    return formulas.map((_, i) => s.value(i, 5));
  };
  const code = (v: unknown) => (v as { code?: string }).code;

  it('COMBIN with huge arguments answers #NUM! at once instead of looping', () => {
    const t = Date.now();
    const [v] = calc(['=COMBIN(1E9,5E8)']);
    expect(code(v)).toBe('#NUM!');
    expect(Date.now() - t).toBeLessThan(300);
    // C(52,5) = 2,598,960 (poker hands)
    expect(calc(['=COMBIN(52,5)'])[0]).toBe(2598960);
  });

  it('COUNTA counts the empty text a formula gives', () => {
    expect(calc(['=COUNTA(A1:A3)'], { A1: 'x', A2: '=""', A3: '' })[0]).toBe(2);
  });

  it('AND and OR give an error found after the answer is known, and #VALUE! with nothing to decide', () => {
    const [a, b, c, d, e] = calc(['=AND(FALSE,1/0)', '=OR(TRUE,1/0)', '=AND(A1:A2)', '=OR(A1:A2)', '=AND(TRUE,1,FALSE)'], { A1: 'x', A2: 'y' });
    expect(code(a)).toBe('#DIV/0!');
    expect(code(b)).toBe('#DIV/0!');
    expect(code(c)).toBe('#VALUE!');
    expect(code(d)).toBe('#VALUE!');
    expect(e).toBe(false);
  });

  it('SUBTOTAL takes 1 to 11 and 101 to 111 only', () => {
    const [a, b, c] = calc(['=SUBTOTAL(9,A1:A2)', '=SUBTOTAL(109,A1:A2)', '=SUBTOTAL(209,A1:A2)'], { A1: '1', A2: '2' });
    expect([a, b]).toEqual([3, 3]);
    expect(code(c)).toBe('#VALUE!');
  });
});

import { rowsOf, type Block } from '../src/sheet/args';

describe('Large arrays and odd arguments', () => {
  const code = (v: unknown) => (v as { code?: string }).code;
  const calc = (formulas: string[], cells: Record<string, string> = {}) => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      for (const [ref, v] of Object.entries(cells)) s.setInput(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65, v);
      formulas.forEach((f, i) => s.setInput(i, 5, f));
    });
    return formulas.map((_, i) => s.value(i, 5));
  };

  it('a fraction format with many ? in the denominator is quick', () => {
    const t = Date.now();
    // 0.333… as a fraction: Excel shows at most five digits in the denominator
    expect(formatValue(0.123456789, '# ?/????????').text.trim()).toMatch(/^\d+\/\d+$/);
    expect(Date.now() - t).toBeLessThan(300);
  });

  it('rowsOf reads only the cells held when a range is far bigger than an array can be', () => {
    const b: Block = { block: [[1, 2], [3, 4]], h: 3000, w: 2000 };
    expect(rowsOf(b)).toEqual([[1, 2], [3, 4]]);
  });

  it('TEXTSPLIT gives an error delimiter back, and refuses an answer that is too big', () => {
    expect(code(calc(['=TEXTSPLIT("a,b",1/0)'])[0])).toBe('#DIV/0!');
    // 3000 rows, one of them 3001 wide, padded out: 9 million cells
    const wide = 'a,'.repeat(3000) + 'a;' + 'b;'.repeat(2999) + 'b';
    expect(code(calc(['=TEXTSPLIT(A1,",",";")'], { A1: wide })[0])).toBe('#NUM!');
  });

  it('VSTACK stacks an error value instead of answering with it', () => {
    expect(code(calc(['=VSTACK(1/0,2)'])[0])).toBe('#DIV/0!');
    expect(calc(['=INDEX(VSTACK(1/0,2),2,1)'])[0]).toBe(2);
  });

  it('XLOOKUP in one cell can return a whole row', () => {
    const [a, b] = calc(['=XLOOKUP(1,A1,B1:D1)'], { A1: '1', B1: 'x', C1: 'y', D1: 'z' });
    expect([a, b]).toEqual(['x', undefined]);
  });
});

import { logTicks } from '../src/sheet/chart';
import { boxFromCaches } from '../src/sheet/chart-box';
import { isCard } from '../src/sheet/compound';

describe('Values from files and cells that are out of range', () => {
  it('logTicks ends when the largest value is Infinity', () => {
    // an end that is not a number takes the other end's value: no hundreds of ticks, and no tick of Infinity
    const t = logTicks(1, Infinity);
    expect(t.ticks.every(Number.isFinite)).toBe(true);
    expect(t.ticks).toEqual([1, 10]);
    expect(logTicks(Infinity, Infinity).ticks.every(Number.isFinite)).toBe(true);
    expect(logTicks(Infinity, Infinity).ticks.length).toBeLessThan(5);
    // a range of 600 powers of ten is labeled every few powers
    expect(logTicks(1e-300, 1e300).ticks.length).toBeLessThanOrEqual(31);
  });

  it('a chart reference cached in a file at row 0, or far past the last row, puts no cells anywhere', () => {
    const chart = { id: 1, kind: 'column', series: [] } as never;
    expect(boxFromCaches(chart, [{ ref: 'Sheet1!$A$0:$A$1', values: ['1', '2'] }]).cells).toEqual([]);
    // (the last row of a sheet is 1,048,576)
    expect(boxFromCaches(chart, [{ ref: 'Sheet1!$A$3000000:$A$3000001', values: ['1', '2'] }]).cells).toEqual([]);
  });

  it('a compound card with a list in one of its fields is not a card', () => {
    expect(isCard({ cid: 2244, name: 'aspirin', fields: { Formula: 'C9H8O4' } })).toBe(true);
    expect(isCard({ cid: 2244, name: 'aspirin', fields: { Formula: ['C9H8O4'] } })).toBe(false);
  });
});

import { regression, anovaTwoNoRep, anovaTwoRep, randomNumbers, type ToolOutput } from '../src/sheet/analysis-tools';

describe('Analysis tools', () => {
  const find = (out: ToolOutput | string, label: string, col: number): unknown => {
    if (typeof out === 'string') throw new Error(out);
    return out.cells.find((r) => r[0] === label)?.[col];
  };

  it('Regression counts the degrees of freedom of the columns it kept when one is a combination of the others', () => {
    // x2 = 2 x1: one column is dropped, so the regression has 1 degree of freedom, the residual 6 - 2 = 4, the total 5
    const y = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2];
    const x1 = [1, 2, 3, 4, 5, 6];
    const out = regression(y, [x1, x1.map((v) => 2 * v)], {});
    expect(find(out, 'Regression', 1)).toBe(1);
    expect(find(out, 'Residual', 1)).toBe(4);
    expect(find(out, 'Total', 1)).toBe(5);
  });

  it('Two-factor ANOVA never gives a negative sum of squares for the error on additive data', () => {
    // rows of 5.5e5 to 1e6 and column offsets of 0.3 to 0.6 (found by trying random values): the sums of squares
    // are about 1e12 and the rounding of subtracting them about 1e-3, so the error sum of squares of this exactly
    // additive data comes out below 0 (about -9e-4) when it is not held at 0
    const rows = [777572.3458396143, 557487.8692661821, 583953.7738049187, 951564.4619248642, 927962.6252027054, 907187.7362007218, 790991.4375473706];
    const cols = [0.44943630702301685, 0.5796114207616129, 0.5428687335191614, 0.44743731028746686, 0.30825397968676593, 0.31202681847476715];
    const out = anovaTwoNoRep(rows.map((x) => cols.map((y) => x + y)), rows.map((_, i) => `R${i}`), cols.map((_, j) => `C${j}`), 0.05);
    const worst = find(out, 'Error', 1) as number;
    expect(worst).toBeGreaterThanOrEqual(0);
    const reps = [[null, 'x', 'y']];
    for (let s = 0; s < 3; s++) for (let r = 0; r < 2; r++) reps.push([r ? null : `S${s}`, 0.1 * (s + 1) + 0.3 + 0.01 * r, 0.1 * (s + 1) + 0.7 + 0.01 * r] as never);
    const two = anovaTwoRep(reps as never, 2, 0.05);
    expect(find(two, 'Interaction', 1) as number).toBeGreaterThanOrEqual(0);
  });

  it('Random Number Generation finishes patterned series that float precision cannot step, and turns away NaN settings and endless binomials', () => {
    const t = Date.now();
    const got = randomNumbers({ kind: 'patterned', from: 1e16, to: 1e16 + 4, step: 1, repeatEach: 1, repeatSeq: 1 }, 1, 1, Math.random);
    expect(typeof got === 'string' || got.cells.length <= 5).toBe(true);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(typeof randomNumbers({ kind: 'binomial', p: 0.5, trials: 1e12 }, 1, 100, Math.random)).toBe('string');
    expect(typeof randomNumbers({ kind: 'discrete', values: [1, 2], probs: [NaN, NaN] }, 1, 5, Math.random)).toBe('string');
    expect(typeof randomNumbers({ kind: 'uniform', from: NaN, to: 3 }, 1, 5, Math.random)).toBe('string');
    expect(typeof randomNumbers({ kind: 'normal', mean: NaN, sd: 1 }, 1, 5, Math.random)).toBe('string');
  });
});

describe('F distribution functions', () => {
  it('F.TEST does not round the tail to 0 for a huge variance ratio', () => {
    const p = calcOne('=F.TEST(A1:A4,B1:B4)', { A1: '1', A2: '1000', A3: '2000', A4: '5000', B1: '1', B2: '1.0001', B3: '1.0002', B4: '1.0003' });
    expect(p as number).toBeGreaterThan(0);
    expect(p as number).toBeLessThan(1e-6);
  });

  it('F.INV gives a positive answer for a tiny probability, and F.INV(0.05,10,5) is the reciprocal of the upper 5% point of F(5,10)', () => {
    // upper 5% point of F with 5 and 10 degrees of freedom is 3.326 (standard F tables), so F.INV(0.05,10,5) = 1/3.326 = 0.3007
    expect(calcOne('=F.INV(0.05,10,5)') as number).toBeCloseTo(0.3007, 3);
    // a tiny probability is given back by F.DIST at the answer
    expect((calcOne('=F.DIST(F.INV(1E-12,5,5),5,5,TRUE)') as number) / 1e-12).toBeCloseTo(1, 4);
    expect(calcOne('=F.INV(0.95,5,10)') as number).toBeCloseTo(3.326, 3);
  });
});

function calcOne(formula: string, cells: Record<string, string> = {}) {
  const wb = new Workbook(['Sheet1']);
  const s = wb.sheets[0];
  wb.edit('t', () => {
    for (const [ref, v] of Object.entries(cells)) s.setInput(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65, v);
    s.setInput(0, 5, formula);
  });
  return s.value(0, 5);
}

import { boxStats } from '../src/sheet/chart-stats';
import { sparkLimits } from '../src/sheet/sparklines';

describe('Box and sparkline limits', () => {
  it('a box plot whisker does not end inside the box, and tiny values are not all taken as equal', () => {
    // QUARTILE.EXC of [0,0,0,0,0,100] is q1 = 0, q3 = 25: the 100 is an outlier, and the upper whisker has nothing to reach
    const b = boxStats([0, 0, 0, 0, 0, 100])!;
    expect(b.q3).toBe(25);
    expect(b.hi).toBe(25);
    expect(b.outliers).toEqual([100]);
    // values around 1e-9 (nanomolar): 1e-9 spread, an outlier at 1e-3 is an outlier
    const nano = boxStats([1e-9, 2e-9, 3e-9, 4e-9, 5e-9, 1e-3])!;
    expect(nano.outliers).toEqual([1e-3]);
  });

  it('a one-sided custom sparkline limit with no numbers gives no limits, and Minimum above Maximum is put right', () => {
    const g = { kind: 'line' } as never;
    expect(sparkLimits(g, [], { min: 0 })).toBeUndefined();
    expect(sparkLimits(g, [1, 2], { min: 5, max: 3 })).toEqual({ min: 3, max: 5 });
  });
});

import { renameInFormula } from '../src/sheet/names';

describe('Text formats and renamed names', () => {
  it('the @ format puts text in as it is, even with $ in it', () => {
    expect(formatValue('a$&b$$c', '@').text).toBe('a$&b$$c');
    expect(formatValue('x$&', '"Lot "@').text).toBe('Lot x$&');
  });

  it('renaming a name leaves a built-in function of the same spelling alone, unless the name is a LAMBDA', () => {
    expect(renameInFormula('=SUM(A1)+SUM', 'SUM', 'Total', false)).toBe('=SUM(A1)+Total');
    expect(renameInFormula('=SUM(2,3)+SUM', 'SUM', 'Total')).toBe('=Total(2,3)+Total');
  });
});

describe('Dates', () => {
  it('ISOWEEKNUM of 1 January 1900 is week 52 (of 1899), not 0', () => {
    // Excel counts serial 1 (1 January 1900) as a Sunday, so it ends a week that belongs to the year before
    expect(calcOne('=ISOWEEKNUM(DATE(1900,1,1))')).toBe(52);
    expect(calcOne('=ISOWEEKNUM(DATE(2021,1,3))')).toBe(53); // ISO 8601: Sunday 3 January 2021 is in week 53 of 2020
  });
});

import { adjustFormula } from '../src/sheet/formula';

describe('Inserting rows near the end of the sheet', () => {
  it('stops a whole-column range at the last row and turns a cell pushed off into #REF!', () => {
    expect(adjustFormula('=SUM(A1:A1048576)', 'Sheet1', { sheet: 'Sheet1', axis: 'row', at: 0, count: 1 })).toBe('=SUM(A2:A1048576)');
    expect(adjustFormula('=A1048576', 'Sheet1', { sheet: 'Sheet1', axis: 'row', at: 0, count: 1 })).toBe('=#REF!');
  });
});

describe('LET names and defined names', () => {
  it('a LET name hides a defined name of the same spelling when a reference is wanted (ROW)', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      wb.setNames([{ name: 'x', formula: '=Sheet1!$A$7' }]);
      s.setInput(0, 3, '=LET(x,B3:B4,ROW(x))');
    });
    expect(s.value(0, 3)).toBe(3);
  });
});

import { readWithUnit } from '../src/sheet/units';

describe('Typed units', () => {
  it('1H, 13C, 3h and 25C stay text, while 1 h, 5 C, 25°C, -78C and -78 °C are numbers with a unit', () => {
    expect(readWithUnit('1H')).toBeNull();
    expect(readWithUnit('13C')).toBeNull();
    expect(readWithUnit('3h')).toBeNull();
    expect(readWithUnit('3H')).toBeNull();
    expect(readWithUnit('25C')).toBeNull();
    expect(readWithUnit('25°C')?.value).toBe(25);
    expect(readWithUnit('3 h')?.value).toBe(3);
    expect(readWithUnit('3hr')?.value).toBe(3);
    expect(readWithUnit('1 h')?.value).toBe(1);
    expect(readWithUnit('5 C')?.value).toBe(5);
    expect(readWithUnit('-78 °C')?.value).toBe(-78);
    expect(readWithUnit('-78°C')?.value).toBe(-78);
    expect(readWithUnit('-78C')?.value).toBe(-78);
  });
});

import { chemPieces } from '../src/sheet/cell-text';

describe('Chemistry look in a cell', () => {
  it('does not lower the 2 of SN2 or the numbers of PC12, but still lowers those of CH2Cl2', () => {
    expect(chemPieces('SN2').every((p) => p.pos === 'base')).toBe(true);
    expect(chemPieces('PC12').every((p) => p.pos === 'base')).toBe(true);
    expect(chemPieces('CH2Cl2').some((p) => p.pos === 'sub')).toBe(true);
  });
});

import { tableCellLook } from '../src/sheet/table-styles';

describe('Dark table styles', () => {
  it('give body cells a dark fill for their white text when banded rows are off', () => {
    const t = { ...newTable({ r1: 0, c1: 0, r2: 4, c2: 2 }, [], 'TableStyleDark1'), bandRows: false };
    const look = tableCellLook(t, 2, 1)!;
    expect(look.color).toBe('#ffffff');
    expect(look.fill).toBeTruthy();
    expect(look.fill).not.toBe('#ffffff');
  });
});

describe('Analysis output on another existing worksheet', () => {
  it('brings that worksheet to the front before selecting the results', async () => {
    const wb = new Workbook(['Sheet1', 'Sheet2']);
    wb.edit('fill', () => { for (let r = 0; r < 4; r++) wb.sheets[0].setInput(r, 0, String(r + 1)); });
    wb.build(() => {});
    const state = { cur: 0 };
    const goes: number[] = [];
    const view = {
      wb, get sheet() { return wb.sheets[state.cur]; },
      get sel() { return { range: { r1: 0, c1: 0, r2: 0, c2: 0 }, active: { r: 0, c: 0 } }; },
      commitEdit() {}, goSheet(i: number) { state.cur = i; goes.push(i); }, select() {}, refresh() {}, focus() {}, place: () => undefined,
    };
    HTMLDialogElement.prototype.show ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    const ui = new SheetAnalysis({ view: view as never, edit: (l, fn) => wb.edit(l, () => fn(view.sheet)), editSheet: (s, l, fn) => { wb.edit(l, () => fn(s)); return true; }, flash() {} });
    (ui as unknown as { openTool(t: string): void }).openTool('Descriptive Statistics');
    const d = [...document.querySelectorAll('dialog.tool-window')].pop() as HTMLDialogElement;
    const boxes = [...d.querySelectorAll<HTMLInputElement>('input.ref-box')];
    boxes[0].value = 'Sheet1!$A$1:$A$4';
    boxes[1].value = 'Sheet2!$A$1';
    boxes[1].dispatchEvent(new Event('input')); // typing there picks "Output Range"
    expect(wb.sheets.length).toBe(2);
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((r) => setTimeout(r, 30));
    expect(wb.sheets[1].cell(0, 0)).toBeDefined();
    expect(goes).toEqual([1]);
  });
});

import { SheetSparklines } from '../src/ui/sheet-sparkline-ui';
import { SheetData } from '../src/ui/sheet-data-ui';

describe('Other windows stay with their workbook', () => {
  const dialogs = () => {
    HTMLDialogElement.prototype.show ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  };

  it('Create Sparklines does not write into a workbook that is no longer shown', async () => {
    dialogs();
    const mine = new Workbook(['Sheet1']);
    const other = new Workbook(['Sheet1']);
    mine.edit('data', () => { mine.sheet.setInput(0, 0, '1'); mine.sheet.setInput(0, 1, '2'); });
    const view = { wb: mine as Workbook, get sheet() { return this.wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 1 } }, commitEdit() {}, refresh() {}, place: () => undefined };
    const ui = new SheetSparklines({ view: view as unknown as SheetView, edit() {}, flash() {} });
    ui.insert('line');
    const d = [...document.querySelectorAll('dialog.tool-window')].pop() as HTMLDialogElement;
    const boxes = [...d.querySelectorAll<HTMLInputElement>('input.ref-box')];
    boxes[0].value = 'A1:B1'; boxes[1].value = 'C1';
    view.wb = other; // another workbook comes to the front while the window stays open
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(mine.sheet.sparklines.length).toBe(0);
    expect(d.querySelector('.tool-error')?.textContent ?? '').toContain('another workbook');
    document.body.replaceChildren();
  });

  it('Replace All does not change a workbook shown since the window was opened', () => {
    dialogs();
    const mine = new Workbook(['Sheet1']);
    const other = new Workbook(['Sheet1']);
    other.edit('data', () => other.sheet.setInput(0, 0, 'ethanol'));
    const view = {
      wb: mine as Workbook, get sheet() { return this.wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } },
      commitEdit() {}, refresh() {}, focus() {}, place: () => undefined,
    };
    const ui = new SheetData({ view: view as unknown as SheetView, edit() {}, flash() {}, table: () => null, goTo() {}, pasteSpecial() {} });
    ui.findReplace(true);
    const d = document.querySelector<HTMLDialogElement>('dialog.sd-find')!;
    const [what, by] = [...d.querySelectorAll<HTMLInputElement>('input[type=text], input:not([type])')];
    what.value = 'ethanol'; by.value = 'methanol';
    view.wb = other;
    [...d.querySelectorAll('button')].find((b) => b.textContent === 'Replace All')!.click();
    expect(other.sheet.cell(0, 0)?.input).toBe('ethanol');
    expect(d.querySelector('.sd-find-status')?.textContent).toContain('another workbook');
    document.body.replaceChildren();
  });
});

import { wouldCover as pivotWouldCover } from '../src/sheet/pivot-sheet';
import { wouldCover as queryWouldCover } from '../src/sheet/query-sheet';
import { holdsAnything } from '../src/ui/sheet-format-ui';

describe('Cells that hold something besides typed text', () => {
  const R = { r1: 0, c1: 0, r2: 3, c2: 3 };
  const pt = { id: 9, name: 'P', source: '', at: { row: 0, col: 0 }, rows: [], cols: [], values: [], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true } as PivotTable;

  it.each([
    ['a Compound card', { compound: { cid: 702, name: 'x', fields: { Name: 'ethanol' } } }],
    ['a link', { link: 'https://example.org' }],
  ])('%s is covered only after asking, by a PivotTable report, a query load and a table', (_, cell) => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('put', () => s.setCell(1, 1, cell as never));
    expect(pivotWouldCover(s, pt, R)).toBe(true);
    expect(queryWouldCover(s, R, null)).toBe(true);
    expect(holdsAnything(s, R, 0)).toBe(true);
  });
});

describe('COUNTIFS, SUMIFS and the other IFS functions over one cell that holds an error', () => {
  const calc = (formulas: string[], cells: Record<string, string>) => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      for (const [ref, v] of Object.entries(cells)) s.setInput(Number(ref.slice(1)) - 1, ref.charCodeAt(0) - 65, v);
      formulas.forEach((f, i) => s.setInput(i, 5, f));
    });
    return formulas.map((_, i) => s.value(i, 5));
  };
  const code = (v: unknown) => (v as { code?: string }).code ?? v;

  it('count the error cell as a range of one, as COUNTIF does', () => {
    const [a, b, c, d] = calc(['=COUNTIF(A1,"#DIV/0!")', '=COUNTIFS(A1,"#DIV/0!")', '=COUNTIFS(A1,"#DIV/0!",B1,"x")', '=SUMIFS(C1,B1,"x")'], { A1: '=1/0', B1: 'x', C1: '=1/0' });
    expect(a).toBe(1);
    // Excel: COUNTIFS(A1,"#DIV/0!") is 1 as well, and the error in the sum range is added when its row matches
    expect(b).toBe(1);
    expect(c).toBe(1);
    expect(code(d)).toBe('#DIV/0!');
  });
});
