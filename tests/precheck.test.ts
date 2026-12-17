// scripts/precheck.mjs: its options, the changed tests it adds, and when the fix-tests check runs.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { addsFixed, changedTests, HOSTILE, LINT_TESTS, options } from '../scripts/precheck.mjs';

describe('precheck', () => {
  it('takes origin/staging unless --base says otherwise', () => {
    expect(options([])).toEqual({ base: 'origin/staging', body: undefined, labels: '' });
    expect(options(['--base', 'main', '--body', 'pr.md'])).toEqual({ base: 'main', body: 'pr.md', labels: '' });
    expect(options(['--base=main', '--labels=no changelog'])).toEqual({ base: 'main', body: undefined, labels: 'no changelog' });
  });
  it('refuses an unknown argument or an option without its value', () => {
    expect(() => options(['--bsae', 'main'])).toThrow(/unknown argument/);
    expect(() => options(['--body', '--base', 'x'])).toThrow(/--body needs a value/);
    expect(() => options(['main'])).toThrow(/unknown argument/);
  });
  it('runs the test files the branch changed that are still there', () => {
    const there = (p: string) => p !== 'tests/gone.test.ts';
    expect(changedTests(['src/a.ts', 'tests/a.test.ts', 'tests/gone.test.ts', 'tests/helper.ts', 'tests/d/b.test.mjs'], there)).toEqual(['tests/a.test.ts', 'tests/helper.test.ts', 'tests/d/b.test.mjs']);
    expect(changedTests(['tests/mid-await.ts', 'tests/mid-await.test.ts'], () => true)).toEqual(['tests/mid-await.test.ts']);
  });
  it('runs the fix-tests check only for an added "Fixed:" line', () => {
    expect(addsFixed('+Fixed: Canvas: x.\n')).toBe(true);
    expect(addsFixed('+  fixed: y\n')).toBe(true);
    expect(addsFixed('-Fixed: old\n+Changed: z\n')).toBe(false);
  });
  it('checks the branch\'s commit identities, as the commit identities job in Checks does', () => {
    expect(readFileSync('scripts/precheck.mjs', 'utf8')).toMatch(/'scripts\/commit-identity-check\.mjs', base\]/);
    expect(readFileSync('.github/workflows/ci.yml', 'utf8')).toMatch(/commit-identities:[\s\S]*?fetch-depth: 0[\s\S]*?node scripts\/commit-identity-check\.mjs HEAD\^1 HEAD\^2/);
  });
  it('names lint tests that exist', () => {
    expect([...LINT_TESTS, HOSTILE[0]].filter((t) => !existsSync(t))).toEqual([]);
  });
});
