// @vitest-environment jsdom
//
// Bug sweep, batch 7: spreadsheet details (quoted sheet names in formulas from a file, LINEST with
// a large offset, Solver's limit, the weekday series, the Fitted Line in Cells note, the Theme
// menu, Compound look-ups, the pictures kept by the grid) and the vector pictures (EMF+ bitmaps
// used twice, see-through text in SVG, a damaged EMF polyline). Each test failed before its fix.
// No chemistry values: the numbers are made up, or built from a known line or calendar.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Workbook, Sheet } from '../src/sheet/workbook';
import { readFileFormula } from '../src/sheet/array-formulas';
import { excelFunctionNames, notePrefixes, usesUnknownFunction } from '../src/io/xlsx';
import { readLimit } from '../src/io/xlsx-notes';
import { excelFromOpenFormula } from '../src/io/ods';
import { leastSquares } from '../src/sheet/stats';
import { buildProblem } from '../src/sheet/solver-sheet';
import type { SolverModel } from '../src/sheet/solver';
import { addDate } from '../src/sheet/data-tools';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { SheetCompounds } from '../src/ui/sheet-compound-ui';
import { SheetLook } from '../src/ui/sheet-look-ui';
import { chartFromRange } from '../src/sheet/chart';
import { cellStylePatch, cellStyleBorders } from '../src/sheet/cell-styles';
import { WORKBOOK_THEMES, DEFAULT_THEME } from '../src/sheet/themes';
import { playEmfPlus } from '../src/render/emf-plus';
import { emfToSvg } from '../src/render/emf-read';
import { VectorContext } from '../src/render/vector';
import { itemsToSvg } from '../src/render/svg';
import { layoutText } from '../src/text/layout';
import { drawLayout } from '../src/text/draw';
import type { TextRun } from '../src/model';

const A = (s: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(s)!;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + ch.charCodeAt(0) - 64;
  return [Number(m[2]) - 1, col - 1] as const;
};
const range = (r1: number, c1: number, r2: number, c2: number) => ({ r1, c1, r2, c2 });
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
const lastDialog = () => [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;
const buttonOf = (d: HTMLElement, text: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;

/** A view of a workbook, for the windows that don't need a grid. */
function fakeView(wb: Workbook, sel = range(0, 0, 0, 0)) {
  return {
    wb,
    get sheet() { return wb.sheets[wb.active]; },
    get sel() { return { range: sel, active: { r: sel.r1, c: sel.c1 } }; },
    editing: null, commitEdit() {}, select() {}, selectCell() {}, refresh() {}, focus() {}, pickChart() {},
    place: () => undefined, clearOfCharts: (c: unknown) => c, areas: () => [sel],
  };
}

afterEach(() => { document.body.replaceChildren(); });

describe('Quoted sheet names in formulas from a file (1)', () => {
  it('keeps _xlfn. inside a quoted sheet name, and takes it off the function', () => {
    // a sheet called "_xlfn.Data" is allowed; only the prefix on IFS is Excel's
    expect(readFileFormula("'_xlfn.Data'!A1+_xlfn.IFS(A1>0,1,TRUE,2)")).toBe("='_xlfn.Data'!A1+IFS(A1>0,1,TRUE,2)");
    // a quote mark inside text, and text holding a quote that looks like a sheet name
    expect(readFileFormula(`"it's _xlfn.x"&'_xlws.Raw'!B2`)).toBe(`="it's _xlfn.x"&'_xlws.Raw'!B2`);
  });

  it('writes no prefix inside a quoted sheet name that looks like a newer function', () => {
    // a sheet called IFS(1): its name is not a call
    expect(excelFunctionNames("'IFS(1)'!A1+IFS(A1>0,1,TRUE,2)")).toBe("'IFS(1)'!A1+_xlfn.IFS(A1>0,1,TRUE,2)");
  });
});

describe('Table references and text in formulas from a file (1)', () => {
  it('reads an array reference and SINGLE on a quoted sheet as before', () => {
    expect(readFileFormula("SUM(_xlfn.ANCHORARRAY('My Sheet'!A1))")).toBe("=SUM('My Sheet'!A1#)");
    expect(readFileFormula('SUM(_xlfn.ANCHORARRAY(Data!B2))')).toBe('=SUM(Data!B2#)');
    expect(readFileFormula("_xlfn.SINGLE('My Sheet'!A1:A3)")).toBe("=@('My Sheet'!A1:A3)");
  });

  it('does not take the apostrophe escape of a table reference for the start of a sheet name', () => {
    // Table1['#Moles] is a column called #Moles; the ' before # is an escape, not a quote
    expect(readFileFormula("SUM(Table1['#Moles])+_xlfn.XLOOKUP(1,A1:A3,'Data'!B1:B3)")).toBe("=SUM(Table1['#Moles])+XLOOKUP(1,A1:A3,'Data'!B1:B3)");
    expect(readFileFormula("Table1[[#This Row],['[Odd']]]+_xlfn.IFS(1,2)")).toBe("=Table1[[#This Row],['[Odd']]]+IFS(1,2)");
    expect(excelFunctionNames("T['#x]+IFS(1,2)+'S'!A1")).toBe("T['#x]+_xlfn.IFS(1,2)+'S'!A1");
  });

  it('leaves an apostrophe that is not a sheet name (no ! after it) to the formula', () => {
    expect(excelFunctionNames("IFS(1,2)&\"it's\"")).toBe('_xlfn.IFS(1,2)&"it\'s"');
  });

  it('notes prefixes and finds unknown functions only outside quoted names, text and tables', () => {
    const into = new Map<string, string>();
    notePrefixes("'_xlfn.Hidden('!A1+\"_xlfn.Text(\"+_xlfn.NEWFN(1)", into);
    expect([...into.keys()]).toEqual(['NEWFN']);
    const none = new Map<string, string>();
    notePrefixes("T['#a]+_xlfn.OTHERFN(1)+'S'!A1", none);
    expect([...none.keys()]).toEqual(['OTHERFN']);
    // a sheet called Odd(1) is not a call of an unknown function
    expect(usesUnknownFunction("'Odd(1)'!A1+SUM(1)", new Set())).toBe(false);
    expect(usesUnknownFunction("'Odd(1)'!A1+NOSUCHFN(1)", new Set())).toBe(true);
  });

  it('keeps a validation limit\'s text and sheet names as written', () => {
    expect(readLimit('custom', '_xlfn.IFS(A1>0,1,TRUE,2)')).toBe('=IFS(A1>0,1,TRUE,2)');
    expect(readLimit('custom', "'_xlfn.Data'!A1>0")).toBe("='_xlfn.Data'!A1>0");
    expect(readLimit('list', '"_xlfn.a,b"')).toBe('_xlfn.a,b');
  });

  it('keeps text in a LibreOffice formula that looks like a prefixed function', () => {
    expect(excelFromOpenFormula('of:=CONCATENATE("_xlfn.SUM(";[.A1])')).toBe('=CONCATENATE("_xlfn.SUM(",A1)');
    expect(excelFromOpenFormula('of:=_xlfn.IFS([.A1]>0;1;TRUE();2)')).toBe('=IFS(A1>0,1,TRUE,2)');
  });
});


describe('LINEST with a large offset (2)', () => {
  it('keeps a predictor whose values are 1E13 plus a small spread', () => {
    // y = 3 + 2 i at x = 1E13 + i, i = 0..9 (exact in binary64, below 2^53): slope 2, and the line
    // meets x = 1E13 at y = 3, so the intercept is 3 - 2E13
    const xs = Array.from({ length: 10 }, (_, i) => [1e13 + i]);
    const y = Array.from({ length: 10 }, (_, i) => 3 + 2 * i);
    const fit = leastSquares(y, xs, true)!;
    expect(fit.coef[0]).toBeCloseTo(2, 9);
    expect(fit.intercept).toBeCloseTo(3 - 2e13, 0);
    expect(fit.df).toBe(8);
  });

  it('LINEST on a sheet gives that slope', () => {
    const wb = new Workbook();
    wb.edit('fill', () => {
      for (let i = 0; i < 10; i++) { wb.sheet.setInput(i, 0, String(3 + 2 * i)); wb.sheet.setInput(i, 1, String(1e13 + i)); }
      wb.sheet.setInput(0, 4, '=INDEX(LINEST(A1:A10,B1:B10),1,1)');
    });
    expect(wb.sheet.value(...A('E1'))).toBeCloseTo(2, 9);
  });

  it('keeps the slope with an offset of 1E14 and of 1E15', () => {
    // exact in binary64 (below 2^53); y = 3 + 2 i
    for (const off of [1e14, 1e15]) {
      const xs = Array.from({ length: 10 }, (_, i) => [off + i]);
      const y = Array.from({ length: 10 }, (_, i) => 3 + 2 * i);
      expect(leastSquares(y, xs, true)!.coef[0]).toBeCloseTo(2, 6);
    }
  });

  it('still drops a column that does not vary, even with rounding noise left by arithmetic', () => {
    // every x the same (0.1, with rounding noise of the kind 0.3 - 0.2 leaves): not a predictor
    const xs = [[0.1], [0.3 - 0.2], [0.1], [0.3 - 0.2], [0.1]];
    expect(leastSquares([1, 2, 3, 4, 6], xs, true)!.coef[0]).toBe(0);
    // a thousand rows of it
    const many = Array.from({ length: 1000 }, (_, i) => [i % 2 ? 1.1 - 1 : 0.1]);
    expect(leastSquares(many.map((_, i) => i % 7), many, true)!.coef[0]).toBe(0);
    // 0.0001 beside 1.0001 - 1, which differ by about 1E-16
    const small = [[0.0001], [1.0001 - 1], [0.0001], [1.0001 - 1], [0.0001]];
    expect(leastSquares([1, 2, 3, 4, 6], small, true)!.coef[0]).toBe(0);
  });

  it('keeps a column through the origin that holds one value (no intercept to take it)', () => {
    // y = 5 x through the origin, with x = 0.1 every time: the one column is the whole model
    const fit = leastSquares([0.5, 0.5, 0.5], [[0.1], [0.1], [0.1]], false)!;
    expect(fit.coef[0]).toBeCloseTo(5, 12);
  });
});

describe('Solver variable cells (3)', () => {
  it('refuses a huge block of variable cells at once, without listing its cells', () => {
    const wb = new Workbook();
    wb.edit('model', () => wb.sheet.setInput(0, 25, '=A1*2'));
    const model: SolverModel = { objective: '$Z$1', goal: 'max', vars: '$A$1:$H$1048576', constraints: [], nonNegative: true, engine: 'simplex' } as SolverModel;
    const t0 = performance.now();
    const got = buildProblem(wb, wb.sheet, model);
    expect(got).toBe('Solver takes at most 200 variable cells.');
    // (listing 8 million cells took seconds, and a whole sheet of them ran out of memory)
    expect(performance.now() - t0).toBeLessThan(100);
  });

  it('counts cells in overlapping blocks once', () => {
    const wb = new Workbook();
    wb.edit('model', () => wb.sheet.setInput(0, 25, '=A1*2'));
    const model = { objective: '$Z$1', goal: 'max', vars: '$A$1:$A$150,$A$100:$A$200', constraints: [], nonNegative: true, engine: 'simplex' } as SolverModel;
    const got = buildProblem(wb, wb.sheet, model);
    // 200 different cells: the most there can be
    expect(typeof got).toBe('object');
    expect((got as { vars: number[] }).vars).toHaveLength(200);
  });
});

describe('Solver constraint sides (3)', () => {
  type Constraint = SolverModel['constraints'][number];
  const model = (constraints: Constraint[]): SolverModel => ({ objective: '$Z$1', goal: 'max', vars: '$A$1:$A$3', constraints, nonNegative: true, engine: 'simplex' } as SolverModel);
  const book = () => { const wb = new Workbook(); wb.edit('model', () => wb.sheet.setInput(0, 25, '=A1*2')); return wb; };

  it('refuses a constraint over a huge block with a message, without listing its cells', () => {
    const wb = book();
    // (a whole sheet's worth was listed cell by cell, millions of them)
    const left = buildProblem(wb, wb.sheet, model([{ lhs: '$B$1:$B$20000', rel: '<=', rhs: '10' } as Constraint]));
    expect(left).toBe('Constraint $B$1:$B$20000: a constraint can cover at most 10,000 cells.');
    const right = buildProblem(wb, wb.sheet, model([{ lhs: '$B$1:$B$20000'.replace('20000', '3'), rel: '<=', rhs: '$C$1:$C$20000' } as Constraint]));
    expect(String(right)).toContain('a constraint can cover at most 10,000 cells.');
    // and a block far beyond what could be listed is refused at once
    const t0 = performance.now();
    expect(String(buildProblem(wb, wb.sheet, model([{ lhs: '$A$1:$XFD$1048576', rel: '<=', rhs: '10' } as Constraint])))).toContain('at most 10,000 cells');
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it('still takes a constraint over a few cells', () => {
    const wb = book();
    const got = buildProblem(wb, wb.sheet, model([{ lhs: '$A$1:$A$3', rel: '<=', rhs: '10' } as Constraint]));
    expect(typeof got).toBe('object');
  });
});

describe('Weekday series (4)', () => {
  // 1 January 2024 is a Monday (the calendar); Excel's serial for it is 45292
  const MON = 45292;

  it('counts weekdays forward from a Monday, a Friday and a weekend day', () => {
    expect(addDate(MON, 1, 'weekday')).toBe(MON + 1);       // Tuesday
    expect(addDate(MON, 5, 'weekday')).toBe(MON + 7);       // the Monday after
    expect(addDate(MON, 7, 'weekday')).toBe(MON + 9);       // Wednesday of the week after
    expect(addDate(MON, 10, 'weekday')).toBe(MON + 14);
    expect(addDate(MON + 4, 1, 'weekday')).toBe(MON + 7);   // Friday + 1: Monday
    expect(addDate(MON + 5, 1, 'weekday')).toBe(MON + 7);   // Saturday + 1: Monday
    expect(addDate(MON + 6, 1, 'weekday')).toBe(MON + 7);   // Sunday + 1: Monday
    expect(addDate(MON + 5, 0, 'weekday')).toBe(MON + 5);   // no steps, no move
    expect(addDate(MON + 5, 6, 'weekday')).toBe(MON + 14);  // Saturday + 6: the Monday after next
  });

  it('counts weekdays back', () => {
    expect(addDate(MON, -1, 'weekday')).toBe(MON - 3);      // the Friday before
    expect(addDate(MON, -5, 'weekday')).toBe(MON - 7);
    expect(addDate(MON + 5, -1, 'weekday')).toBe(MON + 4);  // Saturday - 1: Friday
    expect(addDate(MON + 6, -1, 'weekday')).toBe(MON + 4);  // Sunday - 1: Friday
    expect(addDate(MON + 5, -5, 'weekday')).toBe(MON);      // Saturday - 5: Monday
    expect(addDate(MON + 5, -6, 'weekday')).toBe(MON - 3);
  });

  it('rounds a fractional number of steps as before, also going back', () => {
    // (Math.round: 0.5 rounds up, -0.5 to 0, -1.5 to -1)
    expect(addDate(MON, -0.5, 'weekday')).toBe(MON);
    expect(addDate(MON, -1.5, 'weekday')).toBe(MON - 3);
    expect(addDate(MON, 0.5, 'weekday')).toBe(MON + 1);
    expect(addDate(MON, 1.5, 'weekday')).toBe(MON + 2);
    expect(addDate(MON, 0.4, 'weekday')).toBe(MON);
  });

  it('keeps the time of day', () => {
    expect(addDate(MON + 0.75, 2, 'weekday')).toBe(MON + 2.75);
  });

  it('agrees with counting day by day, over every start and a run of steps', () => {
    const day = (serial: number) => new Date(Date.UTC(1899, 11, 30) + serial * 86400000).getUTCDay(); // 2024 is after 1900: JS's own calendar
    for (let start = MON; start < MON + 14; start++) {
      for (let n = -30; n <= 30; n++) {
        let want = start;
        for (let left = Math.abs(n); left > 0;) { want += Math.sign(n); const d = day(want); if (d !== 0 && d !== 6) left--; }
        expect(addDate(start, n, 'weekday')).toBe(want);
      }
    }
  });

  it('counts a long run in whole weeks', () => {
    // 5 weekdays are a week: 12 345 steps from a Monday is 2 469 weeks on, and 12 347 two days more
    expect(addDate(MON, 12345, 'weekday')).toBe(MON + 2469 * 7);
    expect(addDate(MON, 12347, 'weekday')).toBe(MON + 2469 * 7 + 2);
    expect(addDate(MON, -12345, 'weekday')).toBe(MON - 2469 * 7);
    // from a Wednesday, 3 000 000 steps are 600 000 weeks
    expect(addDate(MON + 2, 3_000_000, 'weekday')).toBe(MON + 2 + 600_000 * 7);
  });
});

describe('Fitted Line in Cells and hidden rows (5)', () => {
  const noteOf = async (hide: boolean) => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => {
      for (let r = 0; r < 5; r++) { wb.sheets[0].setInput(r, 0, String(r)); wb.sheets[0].setInput(r, 1, String(r * 3)); }
      if (hide) wb.sheets[0].setRowHidden(2, true);
    });
    const scatter = chartFromRange(wb.sheets[0], range(0, 0, 4, 1), 'scatter');
    const charts = new SheetCharts({ view: fakeView(wb) as never, flash: vi.fn(), edit: () => {} });
    charts.target = { get: () => scatter, set: () => {}, remove: () => {} };
    const done = charts.fitToCells(0);
    await wait(5);
    const d = lastDialog();
    // (the note sits behind the "i" beside the title)
    const note = d.textContent + [...d.querySelectorAll<HTMLElement>('[data-tip]')].map((i) => i.dataset.tip).join(' ');
    buttonOf(d, 'Cancel').click();
    await done;
    return note;
  };

  it('says that hidden rows are counted by the formulas though the chart leaves them out', async () => {
    const note = await noteOf(true);
    expect(note).toContain('hidden');
    expect(note).toContain('STEYX');
  });

  it('says nothing about it when no row is hidden', async () => {
    expect(await noteOf(false)).not.toContain('hidden');
  });
});

describe('Changing the theme keeps what was set by hand (7)', () => {
  it('leaves Italic and a size typed over a Heading 1 cell, and moves its colours', () => {
    const wb = new Workbook();
    const lab = WORKBOOK_THEMES.find((t) => t.name === 'Lab Notebook')!;
    wb.edit('style', () => {
      wb.sheet.setInput(0, 0, 'Plain heading');
      wb.sheet.setInput(1, 0, 'Edited heading');
      wb.sheet.patchStyle(range(0, 0, 1, 0), cellStylePatch('Heading 1', null));
      wb.sheet.patchStyle(range(0, 0, 1, 0), { borders: cellStyleBorders('Heading 1', null) });
      wb.sheet.patchStyle(range(1, 0, 1, 0), { italic: true, size: 20 });
    });
    const look = new SheetLook({ view: fakeView(wb) as never, edit: (label, fn) => wb.edit(label, () => fn(wb.sheet)), flash: vi.fn() });
    look.setTheme(lab, 'Theme');
    const plain = wb.sheet.styleAt(0, 0)!, edited = wb.sheet.styleAt(1, 0)!;
    // (Heading 1's text is the theme's Text 2 colour, its line the theme's Accent 1)
    expect(plain.color).toBe(lab.colors[2]);
    expect(plain.color).not.toBe(DEFAULT_THEME.colors[2]);
    expect(plain.borders?.bottom?.color).toBe(lab.colors[4]);
    expect(edited.color).toBe(lab.colors[2]);
    expect(edited.italic).toBe(true);
    expect(edited.size).toBe(20);
    expect(edited.bold).toBe(true);
    // the heading nobody changed has no Italic and keeps its own size and Bold
    expect(plain.italic).toBeFalsy();
    expect(plain.size).toBe(15);
    expect(plain.bold).toBe(true);
    // one step back
    wb.undo();
    expect(wb.sheet.styleAt(1, 0)!.color).toBe(DEFAULT_THEME.colors[2]);
  });

  it('leaves borders put on by hand', () => {
    const wb = new Workbook();
    const lab = WORKBOOK_THEMES.find((t) => t.name === 'Lab Notebook')!;
    wb.edit('style', () => {
      wb.sheet.setInput(0, 0, 'Heading');
      wb.sheet.patchStyle(range(0, 0, 0, 0), cellStylePatch('Heading 4', null));
      wb.sheet.patchStyle(range(0, 0, 0, 0), { borders: { top: { style: 'thin', color: '#ff0000' } } });
    });
    const look = new SheetLook({ view: fakeView(wb) as never, edit: (label, fn) => wb.edit(label, () => fn(wb.sheet)), flash: vi.fn() });
    look.setTheme(lab, 'Theme');
    expect(wb.sheet.styleAt(0, 0)!.borders?.top?.color).toBe('#ff0000');
    expect(wb.sheet.styleAt(0, 0)!.color).toBe(lab.colors[2]);
  });
});

describe('Theme borders, side by side (7)', () => {
  it("moves the theme's other borders when one side was set by hand", () => {
    const wb = new Workbook();
    const lab = WORKBOOK_THEMES.find((t) => t.name === 'Lab Notebook')!;
    wb.edit('style', () => {
      wb.sheet.setInput(0, 0, 'Total');
      wb.sheet.patchStyle(range(0, 0, 0, 0), cellStylePatch('Total', null));
      wb.sheet.patchStyle(range(0, 0, 0, 0), { borders: cellStyleBorders('Total', null) });
      // the bottom line changed by hand
      wb.sheet.patchStyle(range(0, 0, 0, 0), { borders: { bottom: { style: 'thin', color: '#ff0000' } } });
    });
    const look = new SheetLook({ view: fakeView(wb) as never, edit: (label, fn) => wb.edit(label, () => fn(wb.sheet)), flash: vi.fn() });
    look.setTheme(lab, 'Theme');
    const b = wb.sheet.styleAt(0, 0)!.borders!;
    // (Total's top line is the theme's Accent 1; the bottom line is the one set by hand)
    expect(b.top?.color).toBe(lab.colors[4]);
    expect(b.bottom).toEqual({ style: 'thin', color: '#ff0000' });
  });
});

describe('Compound conversion over a big selection (8)', () => {
  // counts the cells asked for, one by one
  const asked = { n: 0 };
  const original = Sheet.prototype.cell;
  beforeEach(() => { Sheet.prototype.cell = function (this: Sheet, r: number, c: number) { asked.n++; return original.call(this, r, c); }; });
  afterEach(() => { Sheet.prototype.cell = original; });

  it('reads only the cells in use, in row order, not every cell of the rectangle', () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => {
      wb.sheets[0].setInput(0, 0, 'Aspirin');
      wb.sheets[0].setInput(19999, 25, 'Caffeine');
      wb.sheets[0].setInput(19999, 0, 'Ethanol');
    });
    const ui = new SheetCompounds({ view: fakeView(wb, range(0, 0, 19999, 25)) as never, flash: vi.fn(), edit: () => {}, editSheet: () => true });
    asked.n = 0;
    const list = (ui as unknown as { targets(only: boolean): { r: number; c: number; shown: string }[] }).targets(false);
    expect(list.map((t) => [t.r, t.c, t.shown])).toEqual([[0, 0, 'Aspirin'], [19999, 0, 'Ethanol'], [19999, 25, 'Caffeine']]);
    // (20 000 rows by 26 columns of an empty rectangle were asked one by one)
    expect(asked.n).toBeLessThan(100);
  });

  it('still reads a small block cell by cell, row by row', () => {
    const wb = new Workbook(['Sheet1']);
    wb.edit('fill', () => { wb.sheets[0].setInput(0, 1, 'B'); wb.sheets[0].setInput(1, 0, 'C'); wb.sheets[0].setInput(0, 0, 'A'); });
    const ui = new SheetCompounds({ view: fakeView(wb, range(0, 0, 1, 1)) as never, flash: vi.fn(), edit: () => {}, editSheet: () => true });
    const list = (ui as unknown as { targets(only: boolean): { shown: string }[] }).targets(false);
    expect(list.map((t) => t.shown)).toEqual(['A', 'B', 'C']);
  });
});

describe('Pictures of closed workbooks (9)', () => {
  let frames: FrameRequestCallback[] = [];
  const made = { images: 0 };
  beforeEach(() => {
    frames = [];
    made.images = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('Image', class { complete = true; naturalWidth = 1; onload: (() => void) | null = null; src = ''; constructor() { made.images++; } });
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'canvas' ? document.createElement('canvas') : () => undefined), set: () => true });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('keeps each workbook\'s decoded pictures with that workbook, so a closed one\'s can go', () => {
    const host = new Proxy({ structureBox: () => ({ w: 100, h: 75 }), structureBitmap: () => null } as Partial<SheetViewHost>, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => false) }) as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, host);
    const one = new Workbook(['A']), two = new Workbook(['B']);
    const picture = (view as unknown as { objectImage(src: string): unknown });
    const src = 'data:image/png;base64,iVBORw0KGgo=';
    view.show(one);
    picture.objectImage(src); picture.objectImage(src);
    expect(made.images).toBe(1);
    view.show(two);
    picture.objectImage(src);
    // (the picture of the first workbook is not kept for the second: a single table of every picture ever shown never let one go)
    expect(made.images).toBe(2);
    view.show(one);
    picture.objectImage(src);
    expect(made.images).toBe(2);
  });

  it('holds the split-window scroll of each sheet weakly, so it does not keep a closed workbook alive', () => {
    const host = new Proxy({ structureBox: () => ({ w: 100, h: 75 }), structureBitmap: () => null } as Partial<SheetViewHost>, { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => false) }) as SheetViewHost;
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, host);
    expect((view as unknown as { paneScroll: unknown }).paneScroll).toBeInstanceOf(WeakMap);
    expect((view as unknown as { objImages: unknown }).objImages).toBeInstanceOf(WeakMap);
  });
});

// ---------------------------------------------------------------- vector pictures

/** One EMF+ record: type, flags, size, data size, data. */
function record(type: number, flags: number, data: number[]): number[] {
  const size = 12 + data.length;
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  return [type & 255, type >> 8, flags & 255, flags >> 8, ...u32(size), ...u32(data.length), ...data];
}
const u32le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const f32le = (v: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); return [...new Uint8Array(b.buffer)]; };

describe('Fully see-through text in SVG (11)', () => {
  const measure = (t: string, size: number) => [...t].length * size * 0.5;
  function svgOf(runs: TextRun[]): string {
    const lay = layoutText({ runs, justify: 'left' }, 10, measure);
    const v = new VectorContext();
    drawLayout(v as unknown as CanvasRenderingContext2D, lay, 0, 20);
    return itemsToSvg(v.items, { x1: 0, y1: 0, x2: 100, y2: 40 });
  }

  it('draws text with transparency 100 % at no opacity', () => {
    const svg = svgOf([{ text: 'Ghost', size: 10, color: '#112233', transparency: 1 }]);
    expect(svg).toContain('fill="#112233" fill-opacity="0"');
  });

  it('draws half see-through text at half opacity, and the next run as it was', () => {
    const svg = svgOf([{ text: 'Half', size: 10, color: '#112233', transparency: 0.5 }, { text: 'Solid', size: 10, color: '#112233' }]);
    expect(svg).toContain('fill="#112233" fill-opacity="0.5"');
    // (the second text, with no effect, carries no opacity)
    expect(svg).toMatch(/fill="#112233"[^>]*>Solid</);
    expect(svg).not.toMatch(/fill-opacity="[^"]*"[^>]*>Solid</);
  });

  it('leaves a colour it cannot read as it was, instead of turning it black', () => {
    const v = new VectorContext();
    v.globalAlpha = 0.5;
    // (no colour as CSS writes one: one that depends on where it is, and rgb() with commas and
    // spaces mixed, CSS Color 4 §5.1)
    const colours = ['currentcolor', 'rgb(1, 2 3)'];
    for (const c of colours) { v.fillStyle = c; v.fillRect(0, 0, 1, 1); }
    // (and ones it can: an opacity written as a percentage, CSS's color names (CSS Color 4 §6.1:
    // gray #808080, navy #000080), hsl() (§7: hsl(120, 100%, 25%) is rgb(0, 127.5, 0)) and rgb()
    // with percentages (§5.1: of 255))
    for (const c of ['rgba(10, 20, 30, 50%)', 'gray', 'navy', 'hsl(120, 100%, 25%)', 'rgb(10% 20% 30%)']) { v.fillStyle = c; v.fillRect(0, 0, 1, 1); }
    const fills = v.items.map((i) => (i.kind === 'path' ? i.fill : ''));
    expect(fills).toEqual([...colours, 'rgba(10, 20, 30, 0.25)', 'rgba(128, 128, 128, 0.5)', 'rgba(0, 0, 128, 0.5)', 'rgba(0, 127.5, 0, 0.5)', 'rgba(25.5, 51, 76.5, 0.5)']);
  });

  it('records globalAlpha in the colours of a path, and gives it back after restore', () => {
    const v = new VectorContext();
    v.save();
    v.globalAlpha = 0.25;
    v.fillStyle = '#ff0000';
    v.fillRect(0, 0, 10, 10);
    v.restore();
    v.fillRect(0, 0, 10, 10);
    expect(v.globalAlpha).toBe(1);
    const fills = v.items.map((i) => (i.kind === 'path' ? i.fill : ''));
    expect(fills).toEqual(['rgba(255, 0, 0, 0.25)', '#000']);
  });
});

describe('A damaged EMF polyline (12)', () => {
  /** An EMF of 1000 x 500 pixels from records, each given as its type and its 32-bit fields (the size is worked out), and an end record. */
  function emf(...records: number[][]): Uint8Array {
    const header = new DataView(new ArrayBuffer(108));
    const h = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
    h.forEach((v, i) => header.setInt32(i * 4, v | 0, true));
    const words = [...records.flatMap(([type, ...ints]) => [type, 8 + ints.length * 4, ...ints]), 14, 20, 0, 16, 20];
    const out = new Uint8Array(108 + words.length * 4);
    out.set(new Uint8Array(header.buffer));
    const dv = new DataView(out.buffer);
    words.forEach((v, i) => dv.setInt32(108 + i * 4, v | 0, true));
    return out;
  }
  const good = [4, 0, 0, 1000, 500, 2, 100, 100, 600, 100]; // a Polyline of 2 points, to see that drawing goes on

  it('reads only the points the record holds, not the next record\'s numbers', () => {
    // Polyline: bounds, a count of 3, but room for 2 points (100,100) and (600,100). The end
    // record that follows begins 14, 20: read as a third point it draws a line to (14, 20)
    const svg = emfToSvg(emf([4, 0, 0, 1000, 500, 3, 100, 100, 600, 100]))?.svg ?? '';
    expect(svg).toContain('M100 100L600 100');
    expect(svg).not.toMatch(/L14 20/);
  });

  it('a PolyPolyline claiming more lines than it has room for draws what it holds and the records after it', () => {
    // (a count of a hundred thousand lines read on past the end of the file)
    const svg = emfToSvg(emf([7, 0, 0, 1000, 500, 100000, 2, 2, 100, 100, 600, 100], good))?.svg ?? '';
    expect(svg).toContain('M100 100L600 100');
  });

  it('text claiming more characters than its record holds shows only the characters it holds', () => {
    // ExtTextOutW: 4 characters claimed, "AB" held (the next record's 14 would be a third)
    const svg = emfToSvg(emf([84, 0, 0, 1000, 500, 1, 0, 0, 100, 200, 4, 76, 0, 0, 0, 0, 0, 0, 0x00420041], good))?.svg ?? '';
    expect(svg).toMatch(/>AB<\/text>/);
  });

  it('a clip region claiming more rectangles than its record holds takes only the ones it holds', () => {
    // ExtSelectClipRgn, region data for 3 rectangles holding 1 (0, 0, 50, 50), then a Rectangle record
    const region = [75, 48, 5, 32, 1, 3, 48, 0, 0, 50, 50, 0, 0, 50, 50];
    const svg = emfToSvg(emf(region, [43, 10, 10, 40, 40], good))?.svg ?? '';
    const clip = /<clipPath[^>]*><path d="([^"]*)"/.exec(svg)?.[1] ?? '';
    expect(clip).not.toBe('');
    expect(clip.split('M').length - 1).toBe(1);
  });
});
