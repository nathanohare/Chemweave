// scripts/precheck.mjs: its options, the changed tests it adds, and when the fix-tests check runs.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { addsFixed, batches, changedTests, HOSTILE, lastLine, LINT_TESTS, options, pathsOf, readingTests, readsAsText, staleBase, vitestProgram } from '../scripts/precheck.mjs';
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
    const SRC = "const SRC = join(__dirname, '..', 'src'); ";
    expect(readsAsText(`${SRC}readFileSync(join(SRC, 'ui', 'si-mode.ts'));`, 'src/ui/si-mode.ts')).toBe(true);
    expect(readsAsText(`${SRC}readFileSync(\`\${SRC}/main.ts\`);`, 'src/main.ts')).toBe(true);
    expect(readsAsText(`${SRC}readFileSync(SRC + '/main.ts');`, 'src/main.ts')).toBe(true);
    // Vite's own ways
    expect(readsAsText("import css from '../src/app.css?inline';", 'src/app.css')).toBe(true);
    expect(readsAsText("const files = import.meta.glob('../src/ui/*.ts', { as: 'raw' });", 'src/ui/si-mode.ts')).toBe(true);
    expect(readsAsText("const files = import.meta.glob('../src/ui/*.ts', { as: 'raw' });", 'src/io/cdx.ts')).toBe(false);
    // a script that is run, and a sample beside the test
    expect(readsAsText("execFileSync('node', ['scripts/x.mjs']);", 'scripts/x.mjs')).toBe(true);
    expect(readsAsText("readFileSync(join(__dirname, 'fixtures/a.json'));", 'tests/fixtures/a.json')).toBe(true);
  });
  it('finds a test that lists a folder the file is in', () => {
    const lint = "const walk = (d) => readdirSync(d); walk(join(__dirname, '..', 'src'));";
    expect(readsAsText(lint, 'src/ui/si-mode.ts')).toBe(true);
    expect(readsAsText(lint, 'docs/developers.md')).toBe(false);
    expect(readsAsText("readdirSync(new URL('../.github/workflows/', import.meta.url));", '.github/workflows/ci.yml')).toBe(true);
    expect(readsAsText("import { x } from '../src/main'; readdirSync(tmp);", 'src/main.ts')).toBe(false);
  });
  it('takes a folder\'s path with a slash at its end, and an empty one', () => {
    expect(readsAsText("readdirSync('src/ui');", 'src/ui/')).toBe(true);
    expect(readsAsText("readFileSync('src/ui/x.ts');", 'src/')).toBe(false);
    expect(readsAsText("readFileSync('src/ui/x.ts');", '')).toBe(false);
  });
  it('leaves out a test that only imports the file, names it in a comment, reads none, or reads another of its name', () => {
    expect(readsAsText("import { x } from '../src/main'; readFileSync('a.txt');", 'src/main.ts')).toBe(false);
    expect(readsAsText("// as src/main.ts does\nreadFileSync('a.txt');", 'src/main.ts')).toBe(false);
    expect(readsAsText("expect(needsEntry(['src/main.ts'])).toBe(true);", 'src/main.ts')).toBe(false);
    expect(readsAsText("readFileSync('src/main.ts');", 'src/cli/main.ts')).toBe(false);
    expect(readsAsText("if (name !== 'README.md') readFileSync(name);", 'README.md')).toBe(false);
    expect(readsAsText("readFileSync(join(__dirname, '../README.md'));", 'README.md')).toBe(true);
    expect(readsAsText("readFileSync(join(process.cwd(), 'README.md'));", 'README.md')).toBe(true);
    expect(readsAsText("readFileSync('src/domain.ts');", 'src/main.ts')).toBe(false);
  });
  it('runs the tests that read a changed file, once each, and not a changed test again', () => {
    const sources = {
      'tests/b.test.ts': "readFileSync('src/main.ts'); readFileSync('index.html');",
      'tests/a.test.ts': "readFileSync('index.html');",
      'tests/c.test.ts': "readFileSync('tests/sample.json');",
    };
    expect(readingTests(['src/main.ts', 'index.html'], sources)).toEqual(['tests/a.test.ts', 'tests/b.test.ts']);
    expect(readingTests(['src/main.ts'], sources)).toEqual(['tests/b.test.ts']);
    expect(readingTests(['tests/sample.json'], sources)).toEqual(['tests/c.test.ts']);
    expect(readingTests(['tests/b.test.ts', 'src/main.ts'], sources)).toEqual([]);
  });
  it('follows the helpers and scripts a test imports, directly or through another', () => {
    const sources = {
      'tests/harness.ts': "readFileSync('index.html');",
      'tests/rig.ts': "export { page } from './harness';",
      'tests/direct.test.ts': "import { page } from './harness';",
      'tests/through.test.ts': "const { page } = await import('./rig');",
      'tests/script.test.ts': "import { check } from '../scripts/check.mjs';",
      'tests/other.test.ts': "import { x } from './else';",
      'scripts/check.mjs': "readdirSync(join(root, 'src'));",
    };
    expect(readingTests(['index.html'], sources)).toEqual(['tests/direct.test.ts', 'tests/through.test.ts']);
    expect(readingTests(['src/a.ts'], sources)).toEqual(['tests/script.test.ts']);
    expect(readingTests(['tests/rig.ts'], sources)).toEqual(['tests/through.test.ts']);
    expect(readingTests(['docs/x.md'], sources)).toEqual([]);
  });
  it('would have run what failed on #1458: the menu tests, and those that read src/main.ts', () => {
    expect(LINT_TESTS).toEqual(expect.arrayContaining(['tests/menu-shape.test.ts', 'tests/menu-paths.test.ts']));
    const files = readdirSync('tests').filter((f) => f.endsWith('.test.ts')).map((f) => ({ f: `tests/${f}`, code: readFileSync(`tests/${f}`, 'utf8') }));
    const naming = files.filter(({ code }) => /readFileSync\([^\n]{0,40}src\/main\.ts['`]/.test(code)).map(({ f }) => f);
    expect(naming.length).toBeGreaterThan(50);
    const run = readingTests(['src/main.ts']);
    expect(naming.filter((f) => !run.includes(f))).toEqual([]);
    // index.html, which most tests read through a harness: every test that imports one of them
    const harness = readdirSync('tests').filter((f) => /harness\.ts$/.test(f) && readFileSync(`tests/${f}`, 'utf8').includes('index.html')).map((f) => f.slice(0, -3));
    expect(harness.length).toBeGreaterThan(0);
    const page = readingTests(['index.html']);
    const through = files.filter(({ code }) => harness.some((h) => code.includes(`from './${h}'`))).map(({ f }) => f);
    expect(through.length).toBeGreaterThan(50);
    expect(through.filter((f) => !page.includes(f))).toEqual([]);
  });
  it('reads git\'s paths as they are: spaces, other alphabets, and both names of a rename', () => {
    expect(pathsOf('src/a b.ts\0docs/é.md\0')).toEqual(['src/a b.ts', 'docs/é.md']);
    expect(pathsOf('D  src/old.ts\0A  src/new.ts\0?? x -> y.md\0', 3)).toEqual(['src/old.ts', 'src/new.ts', 'x -> y.md']);
    expect(pathsOf('')).toEqual([]);
    expect(readFileSync('scripts/precheck.mjs', 'utf8')).toMatch(/'status', '--porcelain', '--untracked-files=all', '--no-renames', '-z'/);
  });
  it('splits a list of tests too long for one command line, and loses none', () => {
    expect(batches(['aaaa', 'bbbb', 'cccc'], 10)).toEqual([['aaaa', 'bbbb'], ['cccc']]);
    expect(batches(['a', 'b'])).toEqual([['a', 'b']]);
    expect(batches(['longer than the most'], 5)).toEqual([['longer than the most']]);
  });
  it('runs only the repository\'s own tests, not the copies in worktrees kept inside it', () => {
    // a folder laid out as a repository with an old worktree in it, listed with this repository's settings
    const root = mkdtempSync(join(tmpdir(), 'precheck-copies-'));
    try {
      const copies = ['tests/x.test.ts', 'tests/decisions/1-y.test.ts', '.claude/worktrees/old/tests/x.test.ts', 'worktrees/old/tests/x.test.ts'];
      for (const f of copies) {
        mkdirSync(join(root, dirname(f)), { recursive: true });
        writeFileSync(join(root, f), "import { it } from 'vitest'; it('x', () => {});\n");
      }
      const listed = (...filters: string[]) => {
        const out = execFileSync(process.execPath, [vitestProgram(), 'list', ...filters, '--filesOnly', '--root', root, '--config', resolve('vitest.config.ts')], { encoding: 'utf8' });
        return out.split('\n').map((l) => l.trim().replaceAll('\\', '/')).filter((l) => l.endsWith('.test.ts')).sort();
      };
      expect(listed('tests/x.test.ts')).toEqual(['tests/x.test.ts']);   // a path precheck passes
      expect(listed()).toEqual(['tests/decisions/1-y.test.ts', 'tests/x.test.ts']);   // npm test
    } finally { rmSync(root, { recursive: true, force: true }); }
  }, 60_000);
  it('ends by saying it was not the whole suite, passed or failed', () => {
    expect(lastLine([])).toMatch(/^Precheck: every check here passed\. .*not the whole suite/);
    expect(lastLine(['privacy check', 'change files'])).toMatch(/^Precheck: 2 failed: privacy check; change files\. .*not the whole suite/);
    expect(lastLine([])).toMatch(/hostile-input registration check/);
    expect(lastLine([])).not.toMatch(/fix tests/);
    expect(lastLine([], true)).toMatch(/and its fix tests, not the whole suite/);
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

  it('notices a frozen value taken from one list while another holds the same', () => {
    const two = "const F = [{ frozen: ['x1', 'x2'] }, { frozen: ['x1', 'y1'] }];";
    expect(lostFrozen(two, two)).toEqual([]);
    expect(lostFrozen(two, "const F = [{ frozen: ['x2'] }, { frozen: ['x1', 'y1'] }];")).toEqual(['x1']);
  });
  it('notices a frozen value moved to another list', () => {
    expect(lostFrozen(before, before.replace("'2.def', ", '').replace("['1.abc']", "['1.abc', '2.def']"))).toEqual(['2.def']);
    // (a list given another name keeps its values; lists put in another order do too)
    expect(lostFrozen(before, before.replace("what: 'b'", "what: 'c'"))).toEqual([]);
    expect(lostFrozen(before, "const FROZEN = [\n  { what: 'b', frozen: ['2.def', '2.fed'] },\n  { what: 'a', frozen: ['1.abc'] },\n];")).toEqual([]);
  });
  it('says which lists it cannot read', () => {
    expect(readFrozen("const F = [\n  { frozen: OLD },\n  { frozen: ['a', ...OLD] },\n  { frozen },\n  { frozen: ['b', `c`] as const },\n];")).toEqual({ values: ['a', 'b', 'c'], unread: [2, 3, 4] });
    expect(readFrozen('interface Frozen { frozen: string[] }').unread).toEqual([]);
  });
});
