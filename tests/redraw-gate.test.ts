// The redraw check on pull requests (bench/redraw.mjs, scripts/redraw-gate.mjs): dragging in a big
// drawing fails over its budget or when it got more than 40% slower than the base branch.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
// @ts-expect-error a plain JavaScript module of the benchmarks
import { REDRAW_BUDGETS, REDRAW_FLOOR_MS, redrawVerdict } from '../bench/redraw.mjs';

const at = (one: number, many: number) => [{ one, many }, { one: one + 3, many: many + 30 }];

describe('redraw check (standing rule R6)', () => {
  it('passes the same speed on both sides, under the budgets', () => {
    const v = redrawVerdict(at(4, 70), at(4, 70));
    expect(v.fail).toBe(false);
    expect(v.text).toContain('within its budget');
  });

  it('fails a redraw over its budget even when the base branch was as slow', () => {
    const slow = REDRAW_BUDGETS.many + 10;
    const v = redrawVerdict(at(4, slow), at(4, slow));
    expect(v.fail).toBe(true);
    expect(v.text).toContain(`over its ${REDRAW_BUDGETS.many} ms budget`);
  });

  it('fails a redraw 40% slower than the base branch, but not a small difference', () => {
    expect(redrawVerdict(at(4, 60), at(4, 90)).fail).toBe(true);
    // (more than 40%, but under the floor: a few ms of noise on a fast redraw)
    expect(redrawVerdict(at(3, 70), at(3 + REDRAW_FLOOR_MS - 1, 70)).fail).toBe(false);
    // (the fastest run counts, so one slow run on a busy machine doesn't fail it)
    expect(redrawVerdict(at(4, 70), [{ one: 4, many: 72 }, { one: 30, many: 140 }]).fail).toBe(false);
  });

  it('passes the slowest Checks machines with no change, and still catches 40% on a fast one', () => {
    // (2026-12-09 to 2026-12-18: one structure took 2.8 to 8.8 ms on the base branch, the slow machines as slow on both sides)
    expect(redrawVerdict([{ one: 8.8, many: 94 }], [{ one: 10.0, many: 94 }]).fail).toBe(false);
    expect(redrawVerdict([{ one: 8.8, many: 94 }], [{ one: REDRAW_BUDGETS.one + 0.5, many: 94 }]).fail).toBe(true);
    expect(redrawVerdict([{ one: 2.8, many: 42 }], [{ one: 5.8, many: 42 }]).fail).toBe(true);
  });

  it('fails a redraw that gave no number rather than passing it', () => {
    expect(redrawVerdict([{ one: 4, many: 70 }], [{ one: NaN, many: 70 }]).fail).toBe(true);
    expect(redrawVerdict([{ one: NaN, many: 70 }], [{ one: 4, many: 70 }]).fail).toBe(true);
    expect(redrawVerdict([], [{ one: 4, many: 70 }]).fail).toBe(true);
  });

  it('runs in the Checks workflow (when: tests/ci-workflows.test.ts)', () => {
    expect(readFileSync('.github/workflows/ci.yml', 'utf8')).toContain('node scripts/redraw-gate.mjs http://localhost:4174/ http://localhost:4173/');
  });
});
