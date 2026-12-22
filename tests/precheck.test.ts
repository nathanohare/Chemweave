// scripts/precheck.mjs: its options, the changed tests it adds, and when the fix-tests check runs.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { addsFixed, changedTests, HOSTILE, LINT_TESTS, options, staleBase } from '../scripts/precheck.mjs';
import { lostFrozen, readFrozen } from '../scripts/frozen-check.mjs';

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
  it('fails on a base that is not the remote\'s, and goes on when the remote can\'t be asked', () => {
    expect(staleBase('aaa', 'bbb')).toBe(true);
    expect(staleBase('aaa', 'aaa')).toBe(false);
    expect(staleBase('aaa', null)).toBe(false);
  });
});

describe('frozen prints are only ever added to', () => {
  const before = "const FROZEN = [\n  { what: 'a', frozen: ['1.abc'], },\n  { what: 'b', frozen: ['2.def', '2.fed'] },\n];";
  it('passes a value added beside the old ones', () => {
    expect(lostFrozen(before, before.replace("['1.abc']", "['1.abc', '1.new']"))).toEqual([]);
  });
  it('names a value edited or deleted', () => {
    expect(lostFrozen(before, before.replace("'1.abc'", "'1.xyz'"))).toEqual(['1.abc']);
    expect(lostFrozen(before, before.replace("'2.def', ", ''))).toEqual(['2.def']);
  });
  it('reads a value that holds brackets of its own', () => {
    const sig = `const F = [{ frozen: ['["bullet",1,18,false,"•","","ctr"]'], }];`;
    expect(lostFrozen(sig, sig)).toEqual([]);
    expect(lostFrozen(sig, sig.replace('18', '20'))).toEqual(['["bullet",1,18,false,"•","","ctr"]']);
  });
  it('reads a value written over more than one line', () => {
    expect(lostFrozen("const F = [{ frozen: [\n  'x1',\n  'x2',\n] }];", "const F = [{ frozen: ['x1'] }];")).toEqual(['x2']);
  });
  it('reads a list with a comment in it', () => {
    const list = "const F = [{ frozen: [\n  'x1', // the build of 2026-12-21\n  /* with links: ['L'] */ 'x2',\n] }];";
    expect(readFrozen(list)).toEqual({ values: ['x1', 'x2'], unread: [] });
    expect(lostFrozen(list, list.replace("'x2'", "'x3'"))).toEqual(['x2']);
    expect(lostFrozen("const F = [{ frozen: ['x1', 'x2'] }];", list)).toEqual([]);
    expect(lostFrozen(list, "const F = [{ /* frozen: ['x1', 'x2'] */ }];")).toEqual(['x1', 'x2']);
  });
  it('says which lists it cannot read', () => {
    expect(readFrozen("const F = [\n  { frozen: OLD },\n  { frozen: ['a', ...OLD] },\n  { frozen },\n  { frozen: ['b', `c`] as const },\n];")).toEqual({ values: ['a', 'b', 'c'], unread: [2, 3, 4] });
    expect(readFrozen('interface Frozen { frozen: string[] }').unread).toEqual([]);
  });
});
