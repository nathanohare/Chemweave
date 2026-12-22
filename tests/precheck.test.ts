// scripts/precheck.mjs: its options, the changed tests it adds, and when the fix-tests check runs.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { addsFixed, changedTests, HOSTILE, lastLine, LINT_TESTS, options, readingTests, readsAsText, staleBase } from '../scripts/precheck.mjs';
import { lostFrozen } from '../scripts/frozen-check.mjs';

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
  it('finds each way a test names a file it reads as text', () => {
    const reads = (arg: string) => `const main = readFileSync(${arg}, 'utf8');`;
    for (const arg of ["'src/main.ts'", '"../src/main.ts"', "join(__dirname, '..', 'src/main.ts')", "join(__dirname, '..', 'src', 'main.ts')",
      "new URL('../src/main.ts', import.meta.url)", '`${process.cwd()}/src/main.ts`']) {
      expect(readsAsText(reads(arg), 'src/main.ts'), arg).toBe(true);
    }
    expect(readsAsText("import main from '../src/main.ts?raw';", 'src/main.ts')).toBe(true);
    expect(readsAsText("import.meta.glob('../src/main.ts')", 'src/main.ts')).toBe(true);
    expect(readsAsText("for (const f of ['index.html', 'src/main.ts']) readFileSync(f, 'utf8');", 'index.html')).toBe(true);
    // the folder and the name apart
    expect(readsAsText("const src = (f) => readFileSync(`src/io/${f}`, 'utf8'); src('docx-read.ts');", 'src/io/docx-read.ts')).toBe(true);
    expect(readsAsText("const SRC = join(__dirname, '..', 'src'); readFileSync(join(SRC, 'ui/si-mode.ts'));", 'src/ui/si-mode.ts')).toBe(true);
  });
  it('leaves out a test that only imports the file, names it in a comment, reads none, or reads another of its name', () => {
    expect(readsAsText("import { x } from '../src/main'; readFileSync('a.txt');", 'src/main.ts')).toBe(false);
    expect(readsAsText("// as src/main.ts does\nreadFileSync('a.txt');", 'src/main.ts')).toBe(false);
    expect(readsAsText("expect(needsEntry(['src/main.ts'])).toBe(true);", 'src/main.ts')).toBe(false);
    expect(readsAsText("readFileSync('src/main.ts');", 'src/cli/main.ts')).toBe(false);
    expect(readsAsText("if (name !== 'README.md') readFileSync(name);", 'README.md')).toBe(false);
    expect(readsAsText("readFileSync(join(__dirname, '../README.md'));", 'README.md')).toBe(true);
    expect(readsAsText("readFileSync('src/domain.ts');", 'src/main.ts')).toBe(false);
  });
  it('runs the tests that read a changed file, once each, and none for a changed test or change file', () => {
    const tests = [
      { file: 'tests/b.test.ts', code: "readFileSync('src/main.ts'); readFileSync('index.html');" },
      { file: 'tests/a.test.ts', code: "readFileSync('index.html');" },
      { file: 'tests/c.test.ts', code: "readFileSync('tests/helper.ts'); readFileSync('changes/x.md');" },
    ];
    expect(readingTests(['src/main.ts', 'index.html'], tests)).toEqual(['tests/a.test.ts', 'tests/b.test.ts']);
    expect(readingTests(['src/main.ts'], tests)).toEqual(['tests/b.test.ts']);
    expect(readingTests(['tests/helper.ts', 'changes/x.md'], tests)).toEqual([]);
  });
  it('would have run what failed on #1458: the menu tests, and those that read src/main.ts', () => {
    expect(LINT_TESTS).toEqual(expect.arrayContaining(['tests/menu-shape.test.ts', 'tests/menu-paths.test.ts']));
    expect(readingTests(['src/main.ts'])).toEqual(expect.arrayContaining(['tests/shell-mediums.test.ts', 'tests/triage-app-shell.test.ts', 'tests/review-56-canvas-copy.test.ts']));
  });
  it('ends by saying it was not the whole suite, passed or failed', () => {
    expect(lastLine([])).toMatch(/^Precheck: every check here passed\. .*not the whole suite/);
    expect(lastLine(['privacy check', 'change files'])).toMatch(/^Precheck: 2 failed: privacy check; change files\. .*not the whole suite/);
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
    const sig = `frozen: ['["bullet",1,18,false,"•","","ctr"]'],`;
    expect(lostFrozen(sig, sig)).toEqual([]);
    expect(lostFrozen(sig, sig.replace('18', '20'))).toEqual(['["bullet",1,18,false,"•","","ctr"]']);
  });
  it('reads a value written over more than one line', () => {
    expect(lostFrozen("frozen: [\n  'x1',\n  'x2',\n]", "frozen: ['x1']")).toEqual(['x2']);
  });
});
