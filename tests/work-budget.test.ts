import { expect, it } from 'vitest';
import { TooMuchWork, WorkBudget } from '../src/work-budget';

it('a work budget stops at its limit, stays stopped, and draws on the larger one it is a share of', () => {
  const all = new WorkBudget(10), one = new WorkBudget(6, all);
  one.spend(6);
  expect(() => one.spend(1)).toThrow(TooMuchWork);
  expect(() => one.spend(0)).toThrow(TooMuchWork);
  const two = new WorkBudget(6, all);
  two.spend(4);
  expect(() => two.spend(1)).toThrow(TooMuchWork);
  expect(() => new WorkBudget(5).spend(NaN)).toThrow(TooMuchWork);
});
