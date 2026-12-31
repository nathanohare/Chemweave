// How far a LAMBDA that calls itself may go (kept apart: without a limit, these never end).
import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { isError } from '../src/sheet/values';

const book = (names: Record<string, string>, formulas: string[]) => {
  const wb = new Workbook(), s = wb.sheets[0];
  wb.edit('Names', () => wb.setNames(Object.entries(names).map(([name, formula]) => ({ name, formula }))));
  wb.edit('Type', () => formulas.forEach((f, i) => s.setInput(i, 0, f)));
  return formulas.map((_, i) => { const v = s.value(i, 0); return isError(v) ? v.code : v; });
};

describe('a LAMBDA that calls itself twice at each step', () => {
  it('ends in #NUM! where it would never end, also in thousands of formulas', () => {
    const got = book({ Twice: 'LAMBDA(n,IF(n<1,1,Twice(n-1)+Twice(n-1)))', Same: 'LAMBDA(n,IF(n<1,1,2*Same(n-1)))' }, [...Array.from({ length: 2000 }, (_, i) => `=Twice(${60 + i % 50})`), '=Same(20)']);
    expect(new Set(got.slice(0, 2000))).toEqual(new Set(['#NUM!']));
    // (another one is worked out as before)
    expect(got[2000]).toBe(2 ** 20);
  }, 120_000);
  it('does not stop a formula that ends, after a column of those that never do', () => {
    const got = book({ Twice: 'LAMBDA(n,IF(n<1,1,Twice(n-1)+Twice(n-1)))' }, [...Array.from({ length: 100 }, () => '=Twice(60)'), '=Twice(12)']);
    expect(got[99]).toBe('#NUM!');
    expect(got[100]).toBe(2 ** 12);
  }, 120_000);
  it('is not given a wrong number by an IFERROR inside it', () => {
    expect(book({ Fib: 'LAMBDA(n,IF(n<2,n,IFERROR(Fib(n-1),0)+IFERROR(Fib(n-2),0)))' }, ['=Fib(60)', '=IFERROR(Fib(60),"none")', '=Fib(12)'])).toEqual(['#NUM!', 'none', 144]);
  }, 120_000);
  it('ends as soon in each cell of a column when its name reads a cell beside the formula', () => {
    // (Z1 as the name's formula has it is another cell for each formula: each took all the calls again)
    const at = Date.now(), one = book({ Twice: 'LAMBDA(n,IF(n<1,Z1,Twice(n-1)+Twice(n-1)))' }, ['=Twice(60)']), first = Date.now() - at;
    const got = book({ Twice: 'LAMBDA(n,IF(n<1,Z1,Twice(n-1)+Twice(n-1)))' }, Array.from({ length: 12 }, () => '=Twice(60)'));
    expect(new Set([...one, ...got])).toEqual(new Set(['#NUM!']));
    expect(Date.now() - at - first).toBeLessThan(5 * first + 1000);
  }, 120_000);
});
