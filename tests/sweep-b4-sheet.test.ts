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

import { readTime, limitText, passes, type Validation, type ValidationHost } from '../src/sheet/validation';

describe('Data validation', () => {
  const host = (calls: string[]): ValidationHost => ({ formulaAt: (f) => { calls.push(f); return 0.3; }, sheetNamed: () => undefined });
  const rule = (over: Partial<Validation>): Validation => ({ id: 1, ranges: [{ r1: 0, c1: 0, r2: 0, c2: 0 }], kind: 'decimal', ...over });

  it('turns away impossible times', () => {
    expect(readTime('01:00:60')).toBeNull();
    expect(readTime('12:00:99')).toBeNull();
    expect(readTime('25:00 AM')).toBeNull();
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
    const own = s.tables.find((x) => x.id === got.table.id)!;
    const plain: QTable = { cols: ['Run', 'Day'], types: ['text', 'whole'], rows: [['a', 42], ['b', 43]] };
    wb.edit('Refresh', () => writeResult(s, { row: 0, col: 0 }, plain, own, q));
    expect(s.cell(1, 1)?.style?.numFmt).toBeUndefined();
    expect(s.shownText(1, 1)).toBe('42');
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
      for (let r = 0; r < 12; r++) for (let c = 5; c < 12; c++) s.setInput(r, c, 'old');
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
    // cells beside the report are not its business
    expect(s.cell(0, 11)?.input).toBe('old');
  });
});

import { type PivotTable as PT } from '../src/sheet/pivot';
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
    expect(hammettSigma('t-Bu', 'para')).not.toBeNull();
    expect(hammettSigma('t-Bu', 'para')).toBe(hammettSigma('tBu', 'para'));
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
    const t = logTicks(1, Infinity);
    expect(t.ticks.length).toBeLessThan(700);
    expect(t.min).toBe(1);
    expect(logTicks(Infinity, Infinity).ticks.length).toBeLessThan(700);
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
