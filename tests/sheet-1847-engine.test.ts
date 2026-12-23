// Formulas and the spreadsheet engine: numbers too large to hold, @ with %, LET names for one cell, ROWS of an
// error, blank lookups, Solver's kept models and errors, trials past the cells in use, volatile names inside
// names, answers from an engine that was restarted, trendline equations, Subtotal and filters.

import { describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { parseCellRef } from '../src/sheet/refs';
import { isError, readTyped, type Value } from '../src/sheet/values';
import { formatValue } from '../src/sheet/numfmt';
import { fileFormula, legacyFormula, readFileFormula } from '../src/sheet/array-formulas';
import { modelFromNames, solve, type Problem } from '../src/sheet/solver';
import type { DefinedName } from '../src/sheet/names';
import { fitEquation, fitPoints, fitResults } from '../src/sheet/fit';
import { addSubtotals, outlineGroups, removeSubtotals, setCollapsed } from '../src/sheet/outline';
import { SheetChem, type ChemEngine } from '../src/sheet/sheet-chem';
import type { MolProps } from '../src/sheet/properties';
import { ChemClient, ENGINE_SLOW, SINGLE_MS, type WorkerLike } from '../src/chem/client';
import type { ChemRequest, ChemResponse } from '../src/worker/chem-worker';

const at = (ref: string): [number, number] => { const c = parseCellRef(ref)!; return [c.row, c.col]; };
function book(cells: Record<string, string>): Workbook {
  const wb = new Workbook();
  wb.edit('Set up', () => { for (const [ref, v] of Object.entries(cells)) wb.sheet.setInput(...at(ref), v); });
  return wb;
}
const type = (wb: Workbook, ref: string, v: string) => wb.edit('Type', () => wb.sheet.setInput(...at(ref), v));
const show = (v: Value) => (isError(v) ? v.code : v);
const val = (wb: Workbook, ref: string) => show(wb.sheet.value(...at(ref)));

describe('numbers too large to hold', () => {
  it('keeps 1E500 as the text typed, as Excel does', () => {
    expect(readTyped('1E500')).toEqual({ value: '1E500' });
    expect(readTyped('-1e999').value).toBe('-1e999');
    expect(readTyped('1E308').value).toBe(1e308);
    const wb = book({ A1: '1E500', B1: '=ISNUMBER(A1)', B2: '=ISNUMBER(1E500)', B3: '=1E500', B4: '=IFERROR(-1E500,"none")' });
    expect(val(wb, 'A1')).toBe('1E500');
    expect(val(wb, 'B1')).toBe(false);
    expect(val(wb, 'B2')).toBe(false);
    expect(val(wb, 'B3')).toBe('#NUM!');
    expect(val(wb, 'B4')).toBe('none');
    for (const f of [undefined, '0.00E+00', '0.0', '0%', 'yyyy-mm-dd', '# ?/?']) for (const v of [Infinity, -Infinity, NaN]) expect(formatValue(v, f).text).toBe('#NUM!');
  });
});

describe('@ and %', () => {
  it('takes the cell of its own row first, then the percent', () => {
    const wb = book({ A1: '10', A2: '20', A3: '30', B2: '=@A1:A3%', C3: '=-@A1:A3%', D2: '=@A1:A3%*2', E2: '=@@A1:A3%%', F1: '=@LAMBDA(x,x)(A1:A3)%' });
    expect(val(wb, 'B2')).toBeCloseTo(0.2, 12);
    expect(val(wb, 'C3')).toBeCloseTo(-0.3, 12);
    expect(val(wb, 'D2')).toBeCloseTo(0.4, 12);
    expect(val(wb, 'E2')).toBeCloseTo(0.002, 12);
    expect(val(wb, 'F1')).toBeCloseTo(0.1, 12);
    // a formula of an old file, with the @ Excel would show
    const old = legacyFormula('=A1:A3%');
    expect(old).toBe('=@A1:A3%');
    type(wb, 'G3', old);
    expect(val(wb, 'G3')).toBeCloseTo(0.3, 12);
  });

  it('is written to a file with the % after SINGLE, and read back the same', () => {
    expect(fileFormula('=@A1:A3%', true)).toBe('_xlfn.SINGLE(A1:A3)%');
    expect(fileFormula('=@(A1:A3)%', true)).toBe('_xlfn.SINGLE(A1:A3)%');
    expect(fileFormula('=@(A1:A3%)', true)).toBe('_xlfn.SINGLE(A1:A3%)');
    expect(fileFormula('=@-A1:A3%', true)).toBe('_xlfn.SINGLE(-A1:A3%)');
    expect(readFileFormula('_xlfn.SINGLE(A1:A3)%')).toBe('=@(A1:A3)%');
    const wb = book({ A1: '10', A2: '20', B2: readFileFormula('_xlfn.SINGLE(A1:A2)%') });
    expect(val(wb, 'B2')).toBeCloseTo(0.2, 12);
  });
});

it('LET names given one cell can be used where a reference is needed', () => {
  const wb = book({ A5: '7', C7: '42', B1: '=LET(x,A5,ROW(x))', B2: '=LET(x,A5,COLUMN(x))', B3: '=LET(x,A5,OFFSET(x,2,2))', B4: '=LET(x,A5,y,x,ROW(y))', B5: '=LAMBDA(c,ROW(c))(A5)', B6: '=LET(x,A5+1,ROW(x))', B7: '=LET(x,A5,x,3,ROW(x))' });
  expect(['B1', 'B2', 'B3', 'B4', 'B5'].map((r) => val(wb, r))).toEqual([5, 1, 42, 5, 5]);
  // a worked-out value is no reference, nor is a name given again
  expect(val(wb, 'B6')).toBe('#VALUE!');
  expect(val(wb, 'B7')).toBe('#VALUE!');
  type(wb, 'C7', '43');
  expect(val(wb, 'B3')).toBe(43);
});

it('ROWS and COLUMNS give an error they are given, and 1 for a cell that holds one', () => {
  const wb = book({
    A1: '=1/0', B1: '=ROWS(1/0)', B2: '=COLUMNS(NA())', B3: '=ROWS(#REF!)', B4: '=ROWS(Missing!A1)', B5: '=ROWS(A1)', B6: '=COLUMNS(A1)',
    B7: '=ROWS(A1:C4)', B8: '=COLUMNS(A1:C4)', B9: '=ROWS({1,2;3,4;5,6})', C1: '=ROWS(5)', C2: '=ROWS(INDIRECT("A1"))', C3: '=ROWS(INDIRECT("no"))', C4: '=LET(x,A1,ROWS(x))', C5: '=ROWS()', C6: '=ROWS(INDIRECT("A1:A9"))', C7: '=ROWS(A:A)',
  });
  expect(['B1', 'B2', 'B3', 'B4'].map((r) => val(wb, r))).toEqual(['#DIV/0!', '#N/A', '#REF!', '#REF!']);
  expect(['B5', 'B6', 'B7', 'B8', 'B9', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'].map((r) => val(wb, r))).toEqual([1, 1, 4, 3, 3, 1, 1, '#REF!', 1, '#VALUE!', 9, 1048576]);
});

it('a reference handed back by INDEX, IF, CHOOSE or XLOOKUP to a cell with an error is one row, and their own errors are errors', () => {
  const wb = book({
    A1: '=1/0', A2: '5', B1: '=ROWS(INDEX(A1:A2,1))', B2: '=ROWS(IF(TRUE,A1))', B3: '=COLUMNS(CHOOSE(1,A1,A2))', B4: '=ROWS(XLOOKUP(5,A2,A1))', B5: '=ROWS(IF(TRUE,INDEX(A1:A2,1)))',
    C1: '=ROWS(INDEX(A1:A2,9))', C2: '=ROWS(IF(NA(),A1))', C3: '=COLUMNS(CHOOSE(3,A1,A2))', C4: '=ROWS(XLOOKUP(7,A2,A1))', C5: '=ROWS(A1+0)', C6: '=ROWS(IF(TRUE,NA(),A1))',
  });
  expect(['B1', 'B2', 'B3', 'B4', 'B5'].map((x) => val(wb, x))).toEqual([1, 1, 1, 1, 1]);
  expect(['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((x) => val(wb, x))).toEqual(['#REF!', '#N/A', '#VALUE!', '#N/A', '#DIV/0!', '#N/A']);
});

it('a blank looked up in a range finds the empty cells past the ones in use', () => {
  const wb = book({ A1: 'a', A2: 'b', A3: 'c', D1: '=XMATCH(F1,A1:A10)', D2: '=XLOOKUP(F1,A1:A10,B1:B10,"none")', D3: '=XMATCH(F1,A1:A10,0,-1)', D4: '=XMATCH(F1,A1:A3)', D5: '=XMATCH("z",A1:A10)' });
  const seen = () => ['D1', 'D2', 'D3', 'D4', 'D5'].map((r) => val(wb, r));
  const before = seen();
  expect(before[0]).toBe(4);
  expect(before[1]).not.toBe('none');
  expect(before.slice(2)).toEqual([10, '#N/A', '#N/A']);
  // a cell far below, which none of them reads, changes nothing
  type(wb, 'H50', 'far');
  expect(seen()).toEqual(before);
  // a table wider than the cells in use
  const row = book({ A1: 'a', B1: 'b', A2: '=XMATCH(A9,A1:J1)' });
  expect(val(row, 'A2')).toBe(3);
});

describe('Solver', () => {
  it('reads a kept model whose count of constraints is beyond belief', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const name = (n: string, formula: string): DefinedName => ({ name: n, formula, sheet: s, hidden: true });
    const names = [name('solver_opt', '=Sheet1!$A$1'), name('solver_adj', '=Sheet1!$B$1'), name('solver_num', '=2147483647'), name('solver_lhs1', '=Sheet1!$B$1'), name('solver_rel1', '=1'), name('solver_rhs1', '=5')];
    let reads = 0;
    const counted = new Proxy(names, { get: (t, k, r) => { if (++reads > 100_000) throw new Error('went on and on'); return Reflect.get(t, k, r) as unknown; } });
    expect(modelFromNames(counted, s)?.constraints).toEqual([{ lhs: '=$B$1', rel: '<=', rhs: '=5' }]);
  });

  it('Simplex LP says a constraint is an error at the start, never that it found an answer', () => {
    // the limit is an error only where x is 1, the start
    const p: Problem = {
      n: 1, x0: [1], lower: [0], upper: [10], integer: [false], allDifferent: [], limits: [{ rel: '<=' }],
      evaluate: ([x]) => ({ f: -x, g: [x === 1 ? NaN : x - 3] }),
      precision: 1e-6, intTolerance: 0.01, convergence: 1e-4, deadline: Date.now() + 5000, maxEvaluations: 1000, population: 10, seed: 1,
    };
    expect(solve(p, 'simplex').status).toBe('error');
    expect(solve({ ...p, evaluate: ([x]) => ({ f: -x, g: [x - 3] }) }, 'simplex')).toMatchObject({ status: 'optimal', x: [3] });
  });
});

it('values tried in empty cells past the ones in use count in ranges, and leave nothing behind', () => {
  const wb = book({ A1: '1', A2: '2', B1: '=SUM(A1:A10)', B2: '=COUNT(A1:A10)', B3: '=MAX(A:A)' });
  const s = wb.sheet;
  const key = (ref: string) => at(ref)[0] * 16384 + at(ref)[1];
  const was = [s.lastRow, s.lastCol];
  const got = wb.whatIf([{ s, key: key('A9'), value: 50 }], () => ['B1', 'B2', 'B3'].map((r) => val(wb, r)));
  expect(got).toEqual([53, 3, 50]);
  // to the right of them too
  const wide = book({ A1: '1', A12: '=SUM(A1:F10)' });
  expect(wide.whatIf([{ s: wide.sheet, key: key('F9'), value: 50 }], () => val(wide, 'A12'))).toBe(51);
  expect([s.lastRow, s.lastCol]).toEqual(was);
  expect(['B1', 'B2', 'B3'].map((r) => val(wb, r))).toEqual([3, 2, 2]);
});

it('a name that uses another name holding OFFSET or INDIRECT follows what they point at', () => {
  const wb = book({ A1: '1', A2: '2', B1: 'A2' });
  wb.edit('Names', () => {
    wb.setNames([
      { name: 'Inner', formula: '=INDIRECT(Sheet1!$B$1)' },
      { name: 'Middle', formula: '=Inner*10' },
      { name: 'Outer.name', formula: '=middle+1' },
      // names that use each other end all the same
      { name: 'Ring1', formula: '=Ring2+Inner' }, { name: 'Ring2', formula: '=Ring1' },
    ]);
    wb.sheet.setInput(0, 3, '=Outer.name');
    wb.sheet.setInput(1, 3, '="Outer.name"');
  });
  expect(val(wb, 'D1')).toBe(21);
  type(wb, 'A2', '5');
  expect(val(wb, 'D1')).toBe(51);
  expect(val(wb, 'D2')).toBe('Outer.name');
});

describe('an engine restarted while the workbook is open', () => {
  // (a stand-in's answer: no chemistry is worked out here)
  const answer = (mw: number) => ({ mw } as unknown as MolProps);
  function rig(engine: ChemEngine) {
    const chem = new SheetChem(engine, () => ({ molblock: null }));
    const seen: string[] = [];
    chem.onAnswers = () => { const a = chem.smiles('C'); seen.push(isError(a) ? a.code : String((a as MolProps).mw)); };
    return { chem, seen };
  }

  it('asks again what the engine before it failed on', async () => {
    let broken = true;
    const engine = { ready: true, generation: 1, props: async (m: string[]) => { if (broken) throw new Error('stopped'); return m.map(() => answer(1)); }, substructure: async () => ({ results: [] }) };
    const { chem } = rig(engine);
    chem.smiles('C');
    await chem.settled();
    expect(isError(chem.smiles('C'))).toBe(true);
    // the engine comes up again: the client calls flush
    broken = false;
    engine.generation = 2;
    chem.flush();
    await chem.settled();
    expect(chem.smiles('C')).toEqual(answer(1));
  });

  it('asks only once more when every engine fails on it', async () => {
    let asked = 0;
    const engine = { ready: true, generation: 1, props: async (m: string[]) => { asked++; engine.generation++; return m.map(() => ({ error: 'slow', engineFailed: true as const })); }, substructure: async () => ({ results: [] }) };
    const { chem } = rig(engine);
    chem.smiles('C');
    await chem.settled();
    chem.flush();
    await chem.settled();
    expect(asked).toBe(2);
    expect(isError(chem.smiles('C'))).toBe(true);
  });

  it('counts each time the engine comes up, so a structure it was slow on is worked out by the next one', async () => {
    vi.useFakeTimers();
    try {
      let made = 0;
      const client = new ChemClient('http://localhost/', () => {
        const n = ++made;
        const w: WorkerLike = {
          onmessage: null, onerror: null, onmessageerror: null, terminate: () => {},
          postMessage: (m) => {
            const q = m as ChemRequest & { id: number; mols: string[] };
            const say = (r: unknown) => queueMicrotask(() => w.onmessage?.({ data: r as ChemResponse } as MessageEvent));
            if (q.type === 'init') say({ type: 'ready', ms: 1, version: '1' });
            else if (n > 1) say({ type: 'props', id: q.id, results: q.mols.map(() => answer(2)), ms: 1 });
          },
        };
        return w;
      });
      const { chem, seen } = rig(client);
      client.onReady = () => chem.flush();
      chem.smiles('C');
      await vi.advanceTimersByTimeAsync(SINGLE_MS + 10);
      await vi.advanceTimersByTimeAsync(1000);
      expect(made).toBe(2);
      expect(ENGINE_SLOW).toContain('Try again');
      expect(seen[seen.length - 1]).toBe('2');
    } finally { vi.useRealTimers(); }
  });
});

it('writes the first coefficient of a fitted curve that is too large or small for a number', () => {
  const xs = [2000, 2001, 2002, 2003];
  // y = e^1000·e^(−0.5x), with e^1000 = 1.9700711…×10^434 and e^−1000 = 5.0759588…×10^−435
  const falling = xs.map((x) => Math.exp(1000 - 0.5 * x)), rising = xs.map((x) => Math.exp(0.5 * x - 1000));
  expect(fitEquation(fitPoints('exp', xs, falling)!)).toBe('y = 1.97E+434e^−0.5x');
  expect(fitEquation(fitPoints('exp', xs, rising)!)).toBe('y = 5.076E−435e^0.5x');
  expect(fitEquation(fitPoints('order1', xs, falling)!)).toBe('y = 1.97E+434e^(−0.5x)');
  // y = (x/2000)^200 = x^200 / 2000^200, and 2000^−200 = 2^−200 × 10^−600 = 6.223E−661
  expect(fitEquation(fitPoints('power', xs, xs.map((x) => (x / 2000) ** 200))!)).toBe('y = 6.223E−661x^200');
  const hot = [300, 301, 302, 303].map((t) => ({ t, k: Math.exp(1000 - 300000 / t) }));
  const f = fitPoints('arrhenius', hot.map((p) => p.t), hot.map((p) => p.k))!;
  expect(fitEquation(f)).toBe('k = 1.97E+434·e^(−Ea/RT)');
  expect(fitResults(f)[1]).toBe('A = 1.97E+434');
  // ordinary curves as before
  expect(fitEquation(fitPoints('exp', [0, 1, 2], [2, 2 * Math.E, 2 * Math.E ** 2])!)).toBe('y = 2e^1x');
});

describe('Subtotal and filters', () => {
  const list = () => {
    const wb = book({ A1: 'Solvent', B1: 'mL', A2: 'THF', B2: '1', A3: 'THF', B3: '2', A4: 'DMF', B4: '3' });
    return wb;
  };

  it('Remove All shows collapsed rows when the filter has no conditions', () => {
    for (const filter of [false, true]) {
      const wb = list(), s = wb.sheet;
      let R = { r1: 0, c1: 0, r2: 3, c2: 1 };
      wb.edit('Subtotal', () => {
        const made = addSubtotals(s, R, { by: 0, fn: 9, cols: [1], replace: true });
        if (typeof made === 'string') throw new Error(made);
        R = made;
        if (filter) s.setFilter({ range: R, conditions: {} });
      });
      wb.edit('Collapse', () => setCollapsed(s, 'row', outlineGroups(s, 'row').sort((a, b) => b.level - a.level)[0], true));
      expect(s.hiddenRows.size).toBeGreaterThan(0);
      wb.edit('Remove All', () => { removeSubtotals(s, R); });
      expect(s.hiddenRows.size, `filter: ${filter}`).toBe(0);
    }
  });

  it('Remove All shows the collapsed rows that the filter\'s conditions let through', () => {
    const wb = list(), s = wb.sheet;
    let R = { r1: 0, c1: 0, r2: 3, c2: 1 };
    wb.edit('Subtotal', () => { R = addSubtotals(s, R, { by: 0, fn: 9, cols: [1], replace: true }) as typeof R; s.setFilter({ range: R, conditions: { 1: { kind: 'compare', op: '<>', value: 999 } } }); });
    wb.edit('Collapse', () => setCollapsed(s, 'row', outlineGroups(s, 'row').sort((a, b) => b.level - a.level)[0], true));
    expect(s.hiddenRows.size).toBeGreaterThan(0);
    wb.edit('Remove All', () => { removeSubtotals(s, R); });
    expect(s.hiddenRows.size).toBe(0);
  });

  it('a SUBTOTAL in a name follows the filter too', () => {
    // (1 + 2 + 4 = 7; without the 2, 5)
    const wb = book({ B1: 'n', B2: '1', B3: '2', B4: '4', D1: '=Tot' }), s = wb.sheet;
    wb.setNames([{ name: 'Tot', formula: `=SUBTOTAL(9,${s.name}!$B$2:$B$4)` }]);
    wb.recalc();
    expect(val(wb, 'D1')).toBe(7);
    wb.edit('Filter', () => { s.setFilter({ range: { r1: 0, c1: 1, r2: 3, c2: 1 }, conditions: { 1: { kind: 'compare', op: '<>', value: 2 } } }); s.applyFilter(); });
    expect(val(wb, 'D1')).toBe(5);
  });

  it('SUBTOTAL is worked out again when a filter comes to cover a row hidden by hand', () => {
    const wb = list(), s = wb.sheet;
    wb.edit('Set up', () => { s.setInput(9, 3, '=SUBTOTAL(9,B2:B4)'); s.setRowHidden(2, true); });
    expect(val(wb, 'D10')).toBe(6);
    // the hidden row is now the filter's: left out, as a full recalculation has it
    wb.edit('Filter', () => s.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 1 }, conditions: { 1: { kind: 'compare', op: '<>', value: 2 } } }));
    const now = val(wb, 'D10');
    wb.recalc();
    expect(now).toBe(val(wb, 'D10'));
    expect(now).toBe(4);
    wb.undo();
    expect(val(wb, 'D10')).toBe(6);
  });
});
