// scripts/fix-tests.mjs: which pull requests it checks, how it reads Vitest's report, and, on a
// small repository made here, that a fix's test is run on the code before the fix.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
// @ts-expect-error a plain JavaScript script
import { plan, outcome, caught, runBoth, newFixes, parseFixTests, perFix, LABEL, SPLIT_AT } from '../scripts/fix-tests.mjs';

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

const fixLines = (n: number, from = 1) => Array.from({ length: n }, (_, i) => `Fixed: Canvas: thing ${from + i} works.`).join('\n') + '\n';

describe('the size warning', () => {
  it('shows from 26 fixes, not at 25, and does not change whether the check runs', () => {
    expect(SPLIT_AT).toBe(25);
    const at25 = plan([A('changes/x.md'), A('tests/a.test.ts')], ...files({ 'changes/x.md': fixLines(25) }), []);
    expect(at25.warnings).toEqual([]);
    const at26 = plan([A('changes/x.md'), A('tests/a.test.ts')], ...files({ 'changes/x.md': fixLines(26) }), []);
    expect(at26.warnings).toHaveLength(1);
    expect(at26.warnings[0]).toMatch(/has 26 fixes.*about 25 fixes or fewer, each reviewed on its own/);
    expect(at26.warnings[0]).toContain('docs/developers.md, Rules for changes');
  });

  it('counts only the lines the pull request adds, across change files', () => {
    const changed = [M('changes/a.md'), A('changes/b.md'), A('changes/README.md')];
    const head = { 'changes/a.md': fixLines(30), 'changes/b.md': fixLines(10), 'changes/README.md': fixLines(40) };
    expect(plan(changed, ...files(head, { 'changes/a.md': fixLines(30) }), []).warnings).toEqual([]);
    expect(plan(changed, ...files(head, { 'changes/a.md': fixLines(10) }), []).warnings[0]).toContain('has 30 fixes');
  });

  it('shows with the label too, and a pull request that is not a fix has none', () => {
    const p = plan([A('changes/x.md')], ...files({ 'changes/x.md': fixLines(26) }), [LABEL]);
    expect([p.run, p.errors, p.warnings]).toEqual([false, [], [expect.stringContaining('26 fixes')]]);
    expect(plan([A('changes/x.md')], ...files({ 'changes/x.md': 'Added: a.\n' }), []).warnings).toEqual([]);
  });
});

describe('the fixes a pull request adds', () => {
  it('numbers them across change files by path, then in file order', () => {
    const head = { 'changes/b.md': 'Fixed: b1.\nAdded: x.\nFixed: b2.\n', 'changes/a.md': 'Fixed: a1.\n', 'changes/README.md': 'Fixed: no.\n' };
    expect(newFixes([A('changes/b.md'), A('changes/a.md'), A('changes/README.md'), A('src/x.ts')], ...files(head))).toEqual(['Fixed: a1.', 'Fixed: b1.', 'Fixed: b2.']);
  });

  it('in a modified file, only lines the base does not have; a reworded line adds none', () => {
    const base = { 'changes/a.md': 'Fixed: old one.\nFixed: old two.\n' };
    const add = { 'changes/a.md': 'Fixed: old one.\nFixed: new.\nFixed: old two.\n' };
    expect(newFixes([M('changes/a.md')], ...files(add, base))).toEqual(['Fixed: new.']);
    expect(newFixes([M('changes/a.md')], ...files({ 'changes/a.md': 'Fixed: old one.\nFixed: old two, reworded.\n' }, base))).toEqual([]);
    // a line repeated in the head is new as often as the base lacks it
    expect(newFixes([M('changes/a.md')], ...files({ 'changes/a.md': 'Fixed: same.\nFixed: same.\n' }, { 'changes/a.md': 'Fixed: same.\n' }))).toEqual(['Fixed: same.']);
  });

  it('a deleted change file adds none', () => {
    expect(newFixes([{ status: 'D', path: 'changes/a.md' }], ...files({ 'changes/a.md': 'Fixed: a.\n' }))).toEqual([]);
  });
});

describe('reading the Fix tests section', () => {
  const body = (section: string) => `## What this changes\n\nx\n\n## Fix tests\n\n${section}\n\n## Checklist\n\n1. not mine\n`;

  it('reads tests, several tests, and reasons, and stops at the next heading', () => {
    const r = parseFixTests(body('1. tests/a.test.ts > adds up\n2. tests/a.test.ts > one; tests/b.test.ts > two three\n3. No failing test: shows only in the app'));
    expect(r.errors).toEqual([]);
    expect(r.entries).toEqual([
      { n: 1, refs: ['tests/a.test.ts > adds up'], reason: null },
      { n: 2, refs: ['tests/a.test.ts > one', 'tests/b.test.ts > two three'], reason: null },
      { n: 3, refs: [], reason: 'shows only in the app' },
    ]);
  });

  it('ignores HTML comments (the template\'s example, a commented-out heading) and takes any heading case', () => {
    const t = '<!-- Example:\n1. tests/example.test.ts > x\n-->\n';
    expect(parseFixTests(`## Fix tests\n${t}`).found).toBe(false);
    expect(parseFixTests(`<!--\n## Fix tests\n1. tests/a.test.ts > x\n-->\n`).found).toBe(false);
    const r = parseFixTests(`## fix TESTS\n${t}1. \`tests/a.test.ts > x\`\r\n`);
    expect(r.entries).toEqual([{ n: 1, refs: ['tests/a.test.ts > x'], reason: null }]);
  });

  it('strips nested comments, and an unclosed comment hides the rest, as GitHub shows the description', () => {
    const r = parseFixTests('## Fix tests\n<!<!-- -->-- 1. tests/hidden.test.ts > x -->\n1. tests/a.test.ts > x\n');
    expect(r.entries).toEqual([{ n: 1, refs: ['tests/a.test.ts > x'], reason: null }]);
    expect(parseFixTests('<!-- never closed\n## Fix tests\n1. tests/a.test.ts > x\n').found).toBe(false);
  });

  it('a name with a semicolon stays whole; no section or a blank one is not found', () => {
    expect(parseFixTests(body('1. tests/a.test.ts > a; b')).entries[0].refs).toEqual(['tests/a.test.ts > a; b']);
    expect(parseFixTests('nothing here')).toEqual({ found: false, entries: [], errors: [] });
    expect(parseFixTests('## Fix tests\n\n## Next').found).toBe(false);
  });

  it('reports an empty reason, a line with nothing, a ref that is no test path, and a repeated number', () => {
    const r = parseFixTests(body('1. no failing test:\n2.\n3. src/a.ts > x\n3. tests/a.test.ts > y'));
    expect(r.errors).toEqual([
      'Fix 1 says "no failing test" without saying why.',
      expect.stringContaining('Fix 2 names no test'),
      expect.stringContaining('Fix 3: "src/a.ts > x" doesn\'t start with a test file path'),
      'Fix 3 is listed more than once.',
    ]);
  });
});

describe('the plan with the Fix tests section', () => {
  const changed = [A('changes/x.md'), A('tests/a.test.ts')];
  const two = files({ 'changes/x.md': 'Fixed: Canvas: first thing.\nFixed: Canvas: second thing.\n' });
  const run = (body: string, labels: string[] = []) => plan(changed, ...two, labels, body);

  it('fails for two fixes with no section, listing them and a section to paste', () => {
    const p = run('');
    expect(p.run).toBe(false);
    expect(p.errors[0]).toContain('adds 2 fixes but its description has no "## Fix tests" section');
    expect(p.details).toContain('1. Canvas: first thing.');
    expect(p.details).toContain('2. Canvas: second thing.');
    expect(p.details.join('\n')).toContain('## Fix tests');
  });

  it('fails for a missing number, a number too high, a repeated one, and an empty reason', () => {
    expect(run('## Fix tests\n1. tests/a.test.ts > x\n').errors).toEqual([expect.stringContaining('no line for fix 2: Canvas: second thing.')]);
    expect(run('## Fix tests\n1. tests/a.test.ts > x\n2. tests/a.test.ts > y\n3. tests/a.test.ts > z\n').errors).toEqual([expect.stringContaining('lists fix 3')]);
    expect(run('## Fix tests\n1. tests/a.test.ts > x\n2. tests/a.test.ts > y\n2. tests/a.test.ts > z\n').errors).toEqual(['Fix 2 is listed more than once.']);
    expect(run('## Fix tests\n1. tests/a.test.ts > x\n2. no failing test:  \n').errors).toEqual(['Fix 2 says "no failing test" without saying why.']);
  });

  it('runs when every fix has a test or a reason, and each entry is kept in order', () => {
    const p = run('## Fix tests\n2. no failing test: only in the app\n1. tests/a.test.ts > x\n');
    expect([p.run, p.errors]).toEqual([true, []]);
    expect(p.entries.map((e: { n: number }) => e.n)).toEqual([1, 2]);
  });

  it('does not run when every fix gives a reason, and lists them', () => {
    const p = run('## Fix tests\n1. no failing test: a\n2. no failing test: b\n');
    expect([p.run, p.errors]).toEqual([false, []]);
    expect(p.details).toEqual(['- Fix 1 (Canvas: first thing.): untested: a', '- Fix 2 (Canvas: second thing.): untested: b']);
  });

  it('fails when tests are named but the pull request changes no test file', () => {
    const p = plan([A('changes/x.md')], ...two, [], '## Fix tests\n1. tests/a.test.ts > x\n2. no failing test: b\n');
    expect(p.errors).toEqual([expect.stringContaining('adds or changes no test file')]);
  });

  it('the label skips the whole check, even with no section', () => {
    expect([run('', [LABEL]).run, run('', [LABEL]).errors]).toEqual([false, []]);
  });

  it('one fix with no section is as before; with a section it is checked per fix', () => {
    const one = files({ 'changes/x.md': 'Fixed: Canvas: one thing.\n' });
    const p = plan(changed, ...one, [], '');
    expect([p.run, p.errors, p.entries]).toEqual([true, [], []]);
    expect(plan(changed, ...one, [], '## Fix tests\n\n<!-- example -->\n').entries).toEqual([]);
    expect(plan(changed, ...one, [], '## Fix tests\n1. tests/a.test.ts > x\n').entries).toHaveLength(1);
    expect(plan(changed, ...one, [], '## Fix tests\n3. tests/a.test.ts > x\n').errors).not.toEqual([]);
  });
});

describe('which tests show which fix', () => {
  const fixes = ['Fixed: Canvas: a.', 'Fixed: Canvas: b.', 'Fixed: Canvas: c.'];
  const caughtNames = ['tests/a.test.ts > group adds', 'tests/a.test.ts > group subtracts', 'tests/b.test.ts > other works'];
  const ran = [...caughtNames, 'tests/a.test.ts > group adds zero', 'tests/a.test.ts > passes always'];
  const e = (n: number, ...refs: string[]) => ({ n, refs, reason: null });

  it('" > " between a describe and its test means the same as the space Vitest puts there', () => {
    const r = perFix(fixes.slice(0, 1), [e(1, 'tests/a.test.ts > group > subtracts')], caughtNames, ran, ['tests/a.test.ts']);
    expect(r.errors).toEqual([]);
    expect(r.rows[0].tests).toEqual(['tests/a.test.ts > group subtracts']);
  });

  it('an exact name and a describe prefix are matched; "adds" does not match "adds zero"', () => {
    const r = perFix(fixes, [e(1, 'tests/a.test.ts > group adds'), e(2, 'tests/a.test.ts > group'), e(3, 'tests/b.test.ts > other works')], caughtNames, ran, ['tests/a.test.ts', 'tests/b.test.ts']);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.tests)).toEqual([['tests/a.test.ts > group adds'], ['tests/a.test.ts > group adds', 'tests/a.test.ts > group subtracts'], ['tests/b.test.ts > other works']]);
    expect(perFix(fixes.slice(0, 1), [e(1, 'tests/a.test.ts > group add')], caughtNames, ran).errors).toHaveLength(1);
  });

  it('a whole test file is not a reference, even when it reaches perFix', () => {
    const r = perFix(fixes.slice(0, 1), [e(1, 'tests/b.test.ts')], caughtNames, ran, ['tests/b.test.ts']);
    expect(r.errors).toEqual([expect.stringContaining('"tests/b.test.ts" names a whole test file')]);
    expect(r.rows[0].status).toBe('failed');
  });

  it('a reference that matches a test that did not fail before the fix does not spoil a fix another reference shows', () => {
    const r = perFix(fixes.slice(0, 1), [e(1, 'tests/a.test.ts > passes always', 'tests/b.test.ts > other works')], caughtNames, ran);
    expect(r.errors).toEqual([]);
    expect(r.rows[0].tests).toEqual(['tests/b.test.ts > other works']);
  });

  it('a reference that matches no test that ran is an error, even when another reference of the fix matched', () => {
    const r = perFix(fixes.slice(0, 1), [e(1, 'tests/a.test.ts > group adds', 'tests/a.test.ts > renamed away')], caughtNames, ran);
    expect(r.errors).toEqual([expect.stringContaining('"tests/a.test.ts > renamed away" matches no test that ran')]);
    expect(r.rows[0].status).toBe('failed');
  });

  it('two fixes shown by exactly the same tests fail; overlapping but different sets do not', () => {
    const same = perFix(fixes.slice(0, 2), [e(1, 'tests/a.test.ts > group adds'), e(2, 'tests/a.test.ts > group adds')], caughtNames, ran);
    expect(same.errors).toEqual([expect.stringMatching(/^Fixes 1, 2 are shown by exactly the same test\(s\): each fix needs its own failing test\. If one test really shows several fixes, combine them into one "Fixed:" line, or give all but one a "no failing test/)]);
    expect(same.rows.map((x) => x.status)).toEqual(['failed', 'failed']);
    // a reason is the way out
    expect(perFix(fixes.slice(0, 2), [e(1, 'tests/a.test.ts > group adds'), { n: 2, refs: [], reason: 'same test' }], caughtNames, ran).errors).toEqual([]);
    // {adds} and {adds, subtracts}
    expect(perFix(fixes.slice(0, 2), [e(1, 'tests/a.test.ts > group adds'), e(2, 'tests/a.test.ts > group')], caughtNames, ran).errors).toEqual([]);
  });

  it('a real name with " > " in it is matched as written before " > " is read as a space', () => {
    const menu = ['tests/m.test.ts > Menu > Edit > Undo works', 'tests/m.test.ts > Menu Edit Redo works'];
    const r = perFix(fixes.slice(0, 2), [e(1, 'tests/m.test.ts > Menu > Edit > Undo works'), e(2, 'tests/m.test.ts > Menu > Edit > Redo works')], menu, menu);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.tests)).toEqual([[menu[0]], [menu[1]]]);
    // the start of a real name covers what follows it
    expect(perFix(fixes.slice(0, 1), [e(1, 'tests/m.test.ts > Menu > Edit')], menu, menu).rows[0].tests).toEqual([menu[0]]);
  });

  it('says whether a reference matched no test, or only tests that did not fail before the fix', () => {
    const r = perFix(fixes.slice(0, 2), [e(1, 'tests/a.test.ts > typo'), e(2, 'tests/a.test.ts > passes always')], caughtNames, ran, ['tests/a.test.ts']);
    expect(r.errors).toEqual([
      expect.stringMatching(/^Fix 1 \(Canvas: a\.\): "tests\/a\.test\.ts > typo" matches no test that ran/),
      expect.stringMatching(/^Fix 2 \(Canvas: b\.\): .*matches 1 test\(s\), but none fails on the code before the fix/),
    ]);
    expect(r.rows.map((x) => x.status)).toEqual(['failed', 'failed']);
  });

  it('warns about a test file the pull request does not change (it is not run)', () => {
    const r = perFix(fixes.slice(0, 1), [e(1, 'tests/b.test.ts > other works')], caughtNames, ran, ['tests/a.test.ts']);
    expect(r.warnings).toEqual([expect.stringContaining('tests/b.test.ts is not a test file this pull request adds or changes')]);
  });

  it('a fix with a reason is untested, not a failure; all untested gives no error', () => {
    const r = perFix(fixes.slice(0, 2), [{ n: 1, refs: [], reason: 'app only' }, { n: 2, refs: [], reason: 'workflow' }], [], []);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => [x.status, x.reason])).toEqual([['untested', 'app only'], ['untested', 'workflow']]);
  });

  it('a fix with no entry is an error', () => {
    expect(perFix(fixes.slice(0, 2), [e(1, 'tests/a.test.ts > group adds')], caughtNames, ran).errors).toEqual([expect.stringContaining('Fix 2 (Canvas: b.) has no line')]);
  });
});

describe('Fixed lines are read the way the changelog reads them', () => {
  const one = (text: string) => newFixes([A('changes/x.md')], ...files({ 'changes/x.md': text }));

  it('a lowercase or indented line counts; one inside an HTML comment does not', () => {
    expect(one('fixed: lower case.\n   Fixed: indented.\n<!-- Fixed: commented out. -->\n<!--\nFixed: in a long comment.\n-->\nFIXED: shouting.\n')).toEqual(['fixed: lower case.', 'Fixed: indented.', 'FIXED: shouting.']);
  });

  it('is counted by the plan, the size warning and the short text', () => {
    const lines = Array.from({ length: 26 }, (_, i) => `  fixed: Canvas: thing ${i}.`).join('\n') + '\n<!-- Fixed: not this. -->\n';
    const p = plan([A('changes/x.md'), A('tests/a.test.ts')], ...files({ 'changes/x.md': lines }), []);
    expect(p.fixes).toHaveLength(26);
    expect(p.warnings[0]).toContain('has 26 fixes');
    const two = plan([A('changes/x.md')], ...files({ 'changes/x.md': 'fixed: Canvas: a.\nfixed: Canvas: b.\n' }), []);
    expect(two.details).toContain('1. Canvas: a.');
  });
});

describe('the Fix tests section, written in other ways', () => {
  const refs = (body: string) => parseFixTests(body);

  it('the heading may be any level, bold, or end in a colon; the section ends at a heading of level 1 or 2', () => {
    for (const h of ['## Fix tests:', '## **Fix tests**', '### Fix tests', '## Fix Tests ##', '# Fix tests', '## **Fix tests:**']) {
      expect(refs(`${h}\n1. tests/a.test.ts > x\n`).entries, h).toHaveLength(1);
    }
    expect(refs('### Fix tests\n1. tests/a.test.ts > x\n# Other\n2. tests/a.test.ts > y\n').entries).toHaveLength(1);
    expect(refs('### Fix tests\n1. tests/a.test.ts > x\n### Notes\n2. tests/a.test.ts > y\n').entries).toHaveLength(2);
    expect(refs('## Fix testsing\n1. tests/a.test.ts > x\n').found).toBe(false);
  });

  it('a list marker, a checkbox, or bold may come before the number', () => {
    const r = refs('## Fix tests\n- 1. tests/a.test.ts > a\n* [x] 2. tests/a.test.ts > b\n- [ ] 3) tests/a.test.ts > c\n**4.** tests/a.test.ts > d\n**5**. no failing test: why\n* **6.** tests/a.test.ts > f\n');
    expect(r.errors).toEqual([]);
    expect(r.entries.map((x: { n: number }) => x.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.entries[4]).toEqual({ n: 5, refs: [], reason: 'why' });
    // a number that is just text is not an entry
    expect(refs('## Fix tests\n10 files changed\n1. tests/a.test.ts > a\n').entries).toHaveLength(1);
  });

  it('strips backticks around the whole reference or each part, never one that ends the name', () => {
    const r = refs('## Fix tests\n1. `tests/a.test.ts > one`\n2. `tests/a.test.ts` > `two`\n3. `tests/a.test.ts` > `Menu` > `Edit`; `tests/b.test.ts > three`\n4. tests/a.test.ts > uses `x`\n5. `tests/a.test.ts` > uses `x`\n');
    expect(r.entries.map((x: { refs: string[] }) => x.refs)).toEqual([
      ['tests/a.test.ts > one'],
      ['tests/a.test.ts > two'],
      ['tests/a.test.ts > Menu > Edit', 'tests/b.test.ts > three'],
      ['tests/a.test.ts > uses `x`'],
      ['tests/a.test.ts > uses `x`'],
    ]);
  });

  it('a bare file path is an error in the plan', () => {
    const p = plan([A('changes/x.md'), A('tests/a.test.ts')], ...files({ 'changes/x.md': 'Fixed: Canvas: a.\nFixed: Canvas: b.\n' }), [], '## Fix tests\n1. tests/a.test.ts > x\n2. tests/a.test.ts\n');
    expect(p.run).toBe(false);
    expect(p.errors).toEqual([expect.stringContaining('Fix 2: "tests/a.test.ts" names a whole test file')]);
  });

  it('a fix with no line hints that each line starts with its number, once', () => {
    const p = plan([A('changes/x.md'), A('tests/a.test.ts')], ...files({ 'changes/x.md': 'Fixed: Canvas: a.\nFixed: Canvas: b.\nFixed: Canvas: c.\n' }), [], '## Fix tests\nfix one: tests/a.test.ts > x\n');
    expect(p.errors).toHaveLength(3);
    expect(p.errors[0]).toContain('each line must start with its fix number');
    expect(p.errors[1]).not.toContain('each line must start');
  });
});

describe('a base run that hangs', () => {
  it('counts a hung file\'s tests that pass in the pull request, and only those', () => {
    const base = { testResults: [{ name: '/b/tests/ok.test.ts', status: 'failed', assertionResults: [{ fullName: 'adds', status: 'failed' }] }] };
    const head = { testResults: [
      { name: '/h/tests/ok.test.ts', status: 'passed', assertionResults: [{ fullName: 'adds', status: 'passed' }] },
      { name: '/h/tests/hang.test.ts', status: 'failed', assertionResults: [{ fullName: 'waits', status: 'passed' }, { fullName: 'broken', status: 'failed' }] },
    ] };
    expect(caught(outcome(base, '/b'), outcome(head, '/h'), ['tests/hang.test.ts'])).toEqual(['tests/ok.test.ts > adds', 'tests/hang.test.ts > waits']);
    expect(caught(outcome(base, '/b'), outcome(head, '/h'))).toEqual(['tests/ok.test.ts > adds']);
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
      // two fixes, only the first has a test that fails before it: the second is reported
      writeFileSync(join(dir, 'tests', 'add.test.mjs'), "import { it, expect } from 'vitest';\nimport { add } from '../src/add.mjs';\nit('adds', () => expect(add(2, 3)).toBe(5));\nit('adds zero', () => expect(add(2, 0)).toBe(2));\n");
      const both = runBoth(base, ['tests/add.test.mjs'], ['tests/add.test.mjs'], dir);
      const fixed = ['Fixed: Canvas: adding works.', 'Fixed: Canvas: adding zero works.'];
      const entries = [{ n: 1, refs: ['tests/add.test.mjs > adds'], reason: null }, { n: 2, refs: ['tests/add.test.mjs > adds zero'], reason: null }];
      const r = perFix(fixed, entries, shown(both), [...both.onHead.result.tests.keys()], ['tests/add.test.mjs']);
      expect(r.rows.map((x: { status: string }) => x.status)).toEqual(['shown', 'failed']);
      expect(r.errors).toEqual([expect.stringContaining('Fix 2 (Canvas: adding zero works.): "tests/add.test.mjs > adds zero" matches 1 test(s), but none fails on the code before the fix')]);
      // the copy of the base is gone afterwards
      expect(g('worktree', 'list').trim().split('\n')).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe.skipIf(process.platform === 'win32')('a base run that goes over the time limit', () => {
  it('re-runs each file alone with a section: the file that hangs counts, the other is judged as usual', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fix-tests-hang-'));
    const g = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    const test = (name: string, mod: string, fn: string, body: string) => writeFileSync(join(dir, 'tests', name), `import { it, expect } from 'vitest';\nimport { ${fn} } from '../src/${mod}.mjs';\n${body}\n`);
    try {
      g('init', '-q');
      g('config', 'user.email', 'jdoe@example.com'); g('config', 'user.name', 'Researcher');
      writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
      writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
      mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'tests'));
      // on the base, wait() never answers (the test is allowed far longer than the limit) and double() is wrong
      writeFileSync(join(dir, 'src', 'wait.mjs'), 'export const wait = () => new Promise(() => {});\n');
      writeFileSync(join(dir, 'src', 'double.mjs'), 'export const double = (x) => x + x + (x > 0 ? 1 : 0);\n');
      g('add', '-A'); g('commit', '-qm', 'base');
      const base = g('rev-parse', 'HEAD').trim();
      writeFileSync(join(dir, 'src', 'wait.mjs'), 'export const wait = () => Promise.resolve(1);\n');
      writeFileSync(join(dir, 'src', 'double.mjs'), 'export const double = (x) => x + x;\n');
      test('wait.test.mjs', 'wait', 'wait', "it('answers', async () => expect(await wait()).toBe(1), 120000);");
      test('double.test.mjs', 'double', 'double', "it('doubles', () => expect(double(2)).toBe(4));\nit('doubles zero', () => expect(double(0)).toBe(0));");
      g('add', '-A'); g('commit', '-qm', 'fix');
      symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
      const files = ['tests/wait.test.mjs', 'tests/double.test.mjs'];
      const r = runBoth(base, files, files, dir, { limitMs: 6000, split: true });
      expect(r.onBase.timedOut).toBe(true);
      expect(r.onBase.hung).toEqual(['tests/wait.test.mjs']);
      expect(r.onBase.skipped).toEqual([]);
      const shown = caught(r.onBase.result, r.onHead.result, r.onBase.hung);
      expect(shown.sort()).toEqual(['tests/double.test.mjs > doubles', 'tests/wait.test.mjs > answers']);
      // the fix whose test does not fail before it is still reported, hang or no hang
      const fixes = ['Fixed: Canvas: waiting ends.', 'Fixed: Canvas: doubling works.', 'Fixed: Canvas: doubling zero works.'];
      const entries = [{ n: 1, refs: ['tests/wait.test.mjs > answers'], reason: null }, { n: 2, refs: ['tests/double.test.mjs > doubles'], reason: null }, { n: 3, refs: ['tests/double.test.mjs > doubles zero'], reason: null }];
      const out = perFix(fixes, entries, shown, [...r.onHead.result.tests.keys()], files);
      expect(out.rows.map((x: { status: string }) => x.status)).toEqual(['shown', 'shown', 'failed']);
      expect(out.errors).toEqual([expect.stringContaining('Fix 3 (Canvas: doubling zero works.): "tests/double.test.mjs > doubles zero" matches 1 test(s), but none fails')]);
      expect(g('worktree', 'list').trim().split('\n')).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000);
});
