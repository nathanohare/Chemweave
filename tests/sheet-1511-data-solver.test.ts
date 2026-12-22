// Solver: limits that are a block on another sheet or a name for one, limits that contradict each
// other beside a very large one, and a model on a sheet with a comma in its name.

import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { lp, modelFromNames, modelNames, type SolverModel } from '../src/sheet/solver';
import { answerReport, buildProblem, keepAnswer, refBlocks, runSolver, type SolverRun } from '../src/sheet/solver-sheet';
import { parseRange, splitAreas } from '../src/sheet/refs';

function book(sheets: Record<string, Record<string, string>>): Workbook {
  const wb = new Workbook(Object.keys(sheets));
  wb.edit('set', () => Object.values(sheets).forEach((cells, i) => {
    for (const [ref, v] of Object.entries(cells)) { const a = parseRange(ref)!; wb.sheets[i].setInput(a.r1, a.c1, v); }
  }));
  return wb;
}
const model = (over: Partial<SolverModel>): SolverModel => ({ objective: '', goal: 'max', vars: '', constraints: [], nonNegative: true, engine: 'simplex', ...over });
const solved = (wb: Workbook, m: SolverModel): SolverRun => {
  const run = runSolver(wb, wb.sheets[0], m);
  if (typeof run === 'string') throw new Error(run);
  return run;
};

describe('Solver limits in a block that is not on the sheet', () => {
  // the most of three products, each to its own limit: 10, 50 and 100
  const make = () => {
    const wb = book({ Model: { B1: '0', B2: '0', B3: '0', B4: '=B1', B5: '=B2', B6: '=B3', B7: '=SUM(B1:B3)' }, Limits: { B1: '10', B2: '50', B3: '100', C1: '7' } });
    wb.edit('names', () => wb.setNames([{ name: 'caps', formula: '=Limits!$B$1:$B$3' }]));
    return wb;
  };
  const m = (rhs: string) => model({ objective: '=$B$7', vars: '=$B$1:$B$3', constraints: [{ lhs: '=$B$4:$B$6', rel: '<=', rhs }] });

  it('holds each cell to its own limit, on another sheet, by name or worked out', () => {
    const times2 = [20, 100, 200];
    for (const [rhs, want] of [['=Limits!$B$1:$B$3', [10, 50, 100]], ['caps', [10, 50, 100]], ['=Limits!$B$1:$B$3*2', times2]] as const) {
      const x = solved(make(), m(rhs)).result.x;
      x.forEach((v, i) => expect(v).toBeCloseTo(want[i], 6));
    }
    // one cell there still limits them all
    solved(make(), m('=Limits!$C$1')).result.x.forEach((v) => expect(v).toBeCloseTo(7, 6));
  });

  it('refuses a block of another size', () => {
    const wb = make();
    expect(buildProblem(wb, wb.sheets[0], m('=Limits!$B$1:$B$2'))).toMatch(/must be the same size/);
    expect(buildProblem(wb, wb.sheets[0], { ...m('caps'), constraints: [{ lhs: '=$B$4', rel: '<=', rhs: 'caps' }] })).toMatch(/must be the same size/);
  });

  it('gives each cell its own limit in the Answer Report', () => {
    const wb = make(), run = solved(wb, m('=Limits!$B$1:$B$3'));
    wb.edit('Solver', () => { keepAnswer(wb.sheets[0], run); });
    const rows = answerReport(wb.sheets[0], m('=Limits!$B$1:$B$3'), run, new Date(0)).filter((r) => String(r[4]).includes('<='));
    expect(rows.map((r) => [r[4], r[5]])).toEqual([['$B$4<=Limits!$B$1', 'Binding'], ['$B$5<=Limits!$B$2', 'Binding'], ['$B$6<=Limits!$B$3', 'Binding']]);
  });
});

describe('Simplex LP beside a very large limit', () => {
  it('finds no solution when two limits contradict each other', () => {
    // x1 + x2 can't be at most 3 and at least 5
    expect(lp([1, 1, 0], [[1, 1, 0], [1, 1, 0], [0, 0, 1]], [3, 5, 1e9], ['<=', '>=', '<='], [0, 0, 0], [Infinity, Infinity, Infinity]).status).toBe('infeasible');
    const wb = book({ Model: { A1: '0', A2: '0', A3: '0', B1: '=A1+A2', B2: '=A3' } });
    const m = model({ objective: '=$B$1', vars: '=$A$1:$A$3', constraints: [{ lhs: '=$B$1', rel: '<=', rhs: '3' }, { lhs: '=$B$1', rel: '>=', rhs: '5' }, { lhs: '=$B$2', rel: '<=', rhs: '1000000000' }] });
    expect(solved(wb, m).result.status).toBe('infeasible');
  });

  it('still solves a model whose own numbers are very large or small', () => {
    // the least a + b with a + b at least 5, a at most 2, and c = 1e12 + a: 5
    const r = lp([1, 1, 0], [[1, 1, 0], [1, 0, 0], [-1, 0, 1]], [5, 2, 1e12], ['>=', '<=', '='], [0, 0, 0], [Infinity, Infinity, Infinity]);
    expect(r.status).toBe('optimal');
    expect(r.value).toBeCloseTo(5, 6);
    const wb = book({ Model: { A1: '0', A2: '0', B1: '=3*A1+7*A2', B2: '=A1+A2', B3: '=A1-A2' } });
    const m = model({ objective: '=$B$1', vars: '=$A$1:$A$2', constraints: [{ lhs: '=$B$2', rel: '<=', rhs: '3000000000000' }, { lhs: '=$B$3', rel: '=', rhs: '0' }] });
    // half each: 1.5e12 (3 + 7)
    const got = solved(wb, m).result;
    expect(got.status).toBe('optimal');
    expect(-got.f / 1.5e13).toBeCloseTo(1, 9);
    const tiny = lp([1], [[1]], [3e-9], ['>='], [0], [2e-9]);
    expect(tiny.status).toBe('infeasible');
  });
});

describe('Solver on a sheet with a comma in its name', () => {
  it('reads its saved model back as it was set up', () => {
    const wb = book({ "Run 1, 2's": { A1: '0', A2: '0', B2: '=A1+A2' } });
    const s = wb.sheets[0];
    const m = model({ objective: '=$B$2', vars: '=$A$1,$A$2', constraints: [{ lhs: '=$A$1:$A$2', rel: '<=', rhs: '4' }] });
    const back = modelFromNames(modelNames(m, s), s)!;
    expect(back).toMatchObject({ objective: '=$B$2', vars: '=$A$1,$A$2', constraints: [{ lhs: '=$A$1:$A$2', rel: '<=', rhs: '=4' }] });
    expect(refBlocks("='Run 1, 2''s'!$A$1,'Run 1, 2''s'!$A$2", s)).toEqual([parseRange('A1'), parseRange('A2')]);
    expect(solved(wb, back).result.x.reduce((a, b) => a + b, 0)).toBeCloseTo(8, 6);
  });

  it('splits a list of references at its own commas only', () => {
    expect(splitAreas("'a, b'!A1,'it''s, c'!B2:B3, C4")).toEqual(["'a, b'!A1", "'it''s, c'!B2:B3", ' C4']);
    expect(splitAreas('')).toEqual(['']);
  });
});
