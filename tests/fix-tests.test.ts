// scripts/fix-tests.mjs: which pull requests it checks, how it reads Vitest's report, and, on a
// small repository made here, that a fix's test is run on the code before the fix.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
// @ts-expect-error a plain JavaScript script
import { plan, outcome, caught, runBoth, LABEL } from '../scripts/fix-tests.mjs';

const A = (path: string) => ({ status: 'A', path });
const M = (path: string) => ({ status: 'M', path });
const files = (head: Record<string, string>, base: Record<string, string> = {}) => [(p: string) => head[p] ?? '', (p: string) => base[p] ?? ''] as const;

describe('which pull requests are checked', () => {
  it('a pull request whose new change file has a Fixed line, with its test files and the rest of tests/', () => {
    const p = plan([A('changes/x.md'), M('src/a.ts'), M('tests/a.test.ts'), A('tests/b.test.mjs'), A('tests/fixtures/f.txt'), A('src/c.test.ts'), { status: 'D', path: 'tests/old.test.ts' }],
      ...files({ 'changes/x.md': 'Fixed: Canvas: something.\n' }), []);
    expect(p.run).toBe(true);
    expect(p.tests).toEqual(['tests/a.test.ts', 'tests/b.test.mjs']);
    expect(p.copy).toEqual(['tests/a.test.ts', 'tests/b.test.mjs', 'tests/fixtures/f.txt']);
  });

  it('a change file that gains a Fixed line counts; one that only keeps its Fixed lines doesn\'t', () => {
    const changed = [M('changes/x.md'), M('tests/a.test.ts')];
    expect(plan(changed, ...files({ 'changes/x.md': 'Added: a.\nFixed: b.\n' }, { 'changes/x.md': 'Added: a.\n' }), []).run).toBe(true);
    expect(plan(changed, ...files({ 'changes/x.md': 'Fixed: b, reworded.\n' }, { 'changes/x.md': 'Fixed: b.\n' }), []).run).toBe(false);
  });

  it('not a fix: an Added or Under the hood change file, the README, or none', () => {
    for (const [path, text] of [['changes/x.md', 'Added: a.\nUnder the hood: Fixed: not at the start.\n'], ['changes/README.md', 'Fixed: example\n'], ['docs/x.md', 'Fixed: no\n']]) {
      const p = plan([A(path), A('tests/a.test.ts')], ...files({ [path]: text }), []);
      expect(p.run, path).toBe(false);
      expect(p.why).toContain('Not a fix');
    }
  });

  it('a fix labeled "no failing test" is not run', () => {
    const p = plan([A('changes/x.md'), A('tests/a.test.ts')], ...files({ 'changes/x.md': 'Fixed: a.\n' }), ['bug', LABEL]);
    expect([p.run, p.level]).toEqual([false, 'notice']);
    expect(LABEL).toBe('no failing test');
  });

  it('a fix with no test file is a warning, not a failure', () => {
    const p = plan([A('changes/x.md'), M('src/a.ts'), A('tests/fixtures/only.txt')], ...files({ 'changes/x.md': 'Fixed: a.\n' }), []);
    expect([p.run, p.level]).toEqual([false, 'warning']);
  });
});

describe('reading Vitest\'s reports', () => {
  const base = { testResults: [
    { name: '/tmp/x/base/tests/a.test.ts', status: 'failed', assertionResults: [{ fullName: 'adds', status: 'failed' }, { fullName: 'other', status: 'passed' }, { fullName: 'broken', status: 'failed' }] },
    { name: '/tmp/x/base/tests/b.test.ts', status: 'failed', message: 'Cannot find module ../src/new\nstack', assertionResults: [] },
  ] };
  const head = { testResults: [
    { name: '/repo/tests/a.test.ts', status: 'failed', assertionResults: [{ fullName: 'adds', status: 'passed' }, { fullName: 'other', status: 'passed' }, { fullName: 'broken', status: 'failed' }] },
    { name: '/repo/tests/b.test.ts', status: 'passed', assertionResults: [{ fullName: 'new thing', status: 'passed' }] },
  ] };

  it('counts only a test that fails on the base and passes with the fix', () => {
    // not "broken" (fails on both), not b.test.ts (could not load on the base)
    expect(caught(outcome(base, '/tmp/x/base'), outcome(head, '/repo'))).toEqual(['tests/a.test.ts > adds']);
  });

  it('lists a file that could not load, with why', () => {
    expect(outcome(base, '/tmp/x/base').unloadable).toEqual(['tests/b.test.ts (Cannot find module ../src/new)']);
    expect(outcome({}, '/x').tests.size).toBe(0);
  });

  it('a file that can\'t load on the base gives nothing to count', () => {
    const onlyNew = { testResults: [base.testResults[1]] };
    expect(caught(outcome(onlyNew, '/tmp/x/base'), outcome(head, '/repo'))).toEqual([]);
  });
});

describe.skipIf(process.platform === 'win32')('running a fix\'s tests on the code before it', () => {
  it('finds the test that fails before the fix, and none for a test that passes either way', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fix-tests-repo-'));
    const g = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    try {
      g('init', '-q');
      g('config', 'user.email', 'jdoe@example.com'); g('config', 'user.name', 'Researcher');
      writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
      writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
      mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'tests'));
      writeFileSync(join(dir, 'src', 'add.mjs'), 'export const add = (a, b) => a - b;\n');
      g('add', '-A'); g('commit', '-qm', 'base');
      const base = g('rev-parse', 'HEAD').trim();
      writeFileSync(join(dir, 'src', 'add.mjs'), 'export const add = (a, b) => a + b;\n');
      writeFileSync(join(dir, 'tests', 'add.test.mjs'), "import { it, expect } from 'vitest';\nimport { add } from '../src/add.mjs';\nit('adds', () => expect(add(2, 3)).toBe(5));\nit('adds zero', () => expect(add(2, 0)).toBe(2));\n");
      g('add', '-A'); g('commit', '-qm', 'fix');
      symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
      const shown = (r: { onBase: { result: unknown }, onHead: { result: unknown } }) => caught(r.onBase.result, r.onHead.result);
      expect(shown(runBoth(base, ['tests/add.test.mjs'], ['tests/add.test.mjs'], dir))).toEqual(['tests/add.test.mjs > adds']);
      writeFileSync(join(dir, 'tests', 'add.test.mjs'), "import { it, expect } from 'vitest';\nimport { add } from '../src/add.mjs';\nit('adds zero', () => expect(add(2, 0)).toBe(2));\n");
      expect(shown(runBoth(base, ['tests/add.test.mjs'], ['tests/add.test.mjs'], dir))).toEqual([]);
      // the copy of the base is gone afterwards
      expect(g('worktree', 'list').trim().split('\n')).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
