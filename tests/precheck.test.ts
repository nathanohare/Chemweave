// scripts/precheck.mjs: its options, the changed tests it adds, and when the fix-tests check runs.
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { addsFixed, changedTests, LINT_TESTS, options } from '../scripts/precheck.mjs';

describe('precheck', () => {
  it('takes origin/staging unless --base says otherwise', () => {
    expect(options([])).toEqual({ base: 'origin/staging', body: undefined });
    expect(options(['--base', 'main', '--body', 'pr.md'])).toEqual({ base: 'main', body: 'pr.md' });
  });
  it('runs the test files the branch changed that are still there', () => {
    const there = (p: string) => p !== 'tests/gone.test.ts';
    expect(changedTests(['src/a.ts', 'tests/a.test.ts', 'tests/gone.test.ts', 'tests/helper.ts', 'tests/d/b.test.mjs'], there)).toEqual(['tests/a.test.ts', 'tests/d/b.test.mjs']);
  });
  it('runs the fix-tests check only for an added "Fixed:" line', () => {
    expect(addsFixed('+Fixed: Canvas: x.\n')).toBe(true);
    expect(addsFixed('+  fixed: y\n')).toBe(true);
    expect(addsFixed('-Fixed: old\n+Changed: z\n')).toBe(false);
  });
  it('names lint tests that exist', () => {
    expect(LINT_TESTS.filter((t) => !existsSync(t))).toEqual([]);
  });
});
