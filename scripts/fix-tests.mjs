// A fix's own tests must fail on the code before the fix: otherwise they would not have caught the
// bug, and can't catch it coming back.
//   node scripts/fix-tests.mjs plan <base> [labels]   says whether there is anything to check
//   node scripts/fix-tests.mjs check <base>           runs the check (after npm ci)
// <base> is the commit the pull request merges into (HEAD^1 of the merge commit a pull request's
// run checks out); labels are the pull request's, joined with commas. The Fix tests workflow
// (.github/workflows/fix-tests.yml) runs both on every pull request into staging.
//
// A pull request is a fix when a change file it adds or changes gains a "Fixed:" line
// (changes/README.md). Its test files (tests/**/*.test.*) that it adds or changes are then put,
// with every other file it adds or changes under tests/, into a copy of the base commit, and run
// there: at least one of their tests must fail (a test file that can't even load on the old code
// counts as failing). When none does, the check fails and lists them. A fix that can't be tested
// this way (one that shows only in the real program, or in a workflow) carries the label
// "no failing test" instead, with the reason in the pull request. A fix that adds or changes no
// test gets a warning, not a failure: whether it needs one is for the review.
//
// Why (2026-11-30): "Test too weak" was the second most common cause in the Lessons log: tests
// added with a fix that passed on the old code too, so they never showed the bug.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const LABEL = 'no failing test';
const TEST_FILE = /^tests\/.+\.test\.(ts|tsx|mts|js|mjs)$/;
const FIXED = /^Fixed:/gm;

/**
 * What to check, from the pull request's changed files.
 * @param {{ status: string, path: string }[]} changed  `git diff --name-status` of base..HEAD
 * @param {(path: string) => string} atHead  a file's text in the pull request ('' if none)
 * @param {(path: string) => string} atBase  a file's text in the base ('' if none)
 * @param {string[]} labels
 * @returns {{ run: boolean, why: string, tests: string[], copy: string[], level: 'notice' | 'warning' }}
 */
export function plan(changed, atHead, atBase, labels) {
  const kept = changed.filter((c) => c.status !== 'D');
  const fixedLines = (t) => (t.match(FIXED) ?? []).length;
  const isFix = kept.some((c) => /^changes\/(?!README\.md$)[^/]+\.md$/.test(c.path) && fixedLines(atHead(c.path)) > fixedLines(atBase(c.path)));
  const tests = kept.map((c) => c.path).filter((p) => TEST_FILE.test(p)).sort();
  const copy = kept.map((c) => c.path).filter((p) => p.startsWith('tests/')).sort();
  if (!isFix) return { run: false, why: 'Not a fix (no change file gains a "Fixed:" line): nothing to check.', tests, copy, level: 'notice' };
  if (labels.includes(LABEL)) return { run: false, why: `A fix labeled "${LABEL}": not checked (the pull request says why).`, tests, copy, level: 'notice' };
  if (!tests.length) return { run: false, why: `This fix adds or changes no test file. If a test can show the bug, add one that fails on the code before the fix; if none can, label the pull request "${LABEL}".`, tests, copy, level: 'warning' };
  return { run: true, why: `A fix with ${tests.length} test file(s) to run on the code before it: ${tests.join(', ')}`, tests, copy, level: 'notice' };
}

/**
 * The tests that failed, from Vitest's JSON report, as "file > test" lines; a file that failed with
 * no failed test (it could not load) counts as one.
 * @param {{ testResults?: { name: string, status: string, message?: string, assertionResults?: { fullName: string, status: string }[] }[] }} report
 * @param {string} root the folder the report's file names start with
 */
export function failures(report, root) {
  /** @type {string[]} */
  const out = [];
  for (const f of report.testResults ?? []) {
    const file = f.name.startsWith(root) ? f.name.slice(root.length).replace(/^[\\/]/, '') : f.name;
    const failed = (f.assertionResults ?? []).filter((a) => a.status === 'failed');
    for (const a of failed) out.push(`${file} > ${a.fullName}`);
    if (!failed.length && f.status === 'failed') out.push(`${file} (could not run: ${(f.message ?? '').split('\n')[0].slice(0, 200)})`);
  }
  return out;
}

const git = (args, cwd = '.') => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const show = (rev, path) => { try { return git(['show', `${rev}:${path}`]); } catch { return ''; } };

function changedFiles(base) {
  return git(['diff', '--name-status', '--no-renames', base, 'HEAD']).split('\n').filter(Boolean)
    .map((l) => { const [status, path] = l.split('\t'); return { status: status[0], path }; });
}

/** Writes to the job's summary and outputs when run in Actions. */
function report(lines, outputs = {}) {
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n\n') + '\n');
  if (process.env.GITHUB_OUTPUT) for (const [k, v] of Object.entries(outputs)) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
}

/**
 * Runs the pull request's test files on the base commit. Returns the failures.
 * @param {string} base
 * @param {string[]} tests
 * @param {string[]} copy
 */
export function runOnBase(base, tests, copy, repo = '.') {
  const dir = mkdtempSync(join(tmpdir(), 'fix-tests-'));
  const tree = join(dir, 'base');
  try {
    git(['worktree', 'add', '--detach', '--quiet', tree, base], repo);
    for (const f of copy) {
      mkdirSync(dirname(join(tree, f)), { recursive: true });
      cpSync(join(repo, f), join(tree, f), { recursive: true });
    }
    // the pull request's packages (npm ci ran for it), and the files the install makes
    symlinkSync(resolve(repo, 'node_modules'), join(tree, 'node_modules'), 'dir');
    const pkg = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8'));
    if (pkg.scripts?.postinstall) {
      const r = spawnSync('npm', ['run', '-s', 'postinstall'], { cwd: tree, stdio: 'inherit', shell: process.platform === 'win32' });
      if (r.status !== 0) throw new Error('the base commit\'s postinstall failed');
    }
    const out = join(dir, 'report.json');
    // the exit code is not used: failing is what is wanted here
    spawnSync(process.execPath, [join(tree, 'node_modules', 'vitest', 'vitest.mjs'), 'run', '--reporter=json', `--outputFile=${out}`, ...tests], { cwd: tree, stdio: 'inherit', env: { ...process.env, CI: 'true' } });
    if (!existsSync(out)) throw new Error('Vitest wrote no report on the base commit');
    return failures(JSON.parse(readFileSync(out, 'utf8')), tree);
  } finally {
    try { git(['worktree', 'remove', '--force', tree], repo); } catch { /* not added */ }
    rmSync(dir, { recursive: true, force: true });
  }
}

export function main(argv = process.argv.slice(2)) {
  const [cmd, base, labelText = ''] = argv;
  if (!['plan', 'check'].includes(cmd) || !base) {
    console.error('usage: node scripts/fix-tests.mjs plan|check <base> [labels]');
    return 2;
  }
  const labels = labelText.split(',').map((s) => s.trim()).filter(Boolean);
  const p = plan(changedFiles(base), (f) => show('HEAD', f), (f) => show(base, f), labels);
  if (cmd === 'plan') {
    report([p.level === 'warning' ? `::warning::${p.why}` : p.why], { run: String(p.run) });
    return 0;
  }
  if (!p.run) { report([p.why]); return 0; }
  const failed = runOnBase(base, p.tests, p.copy);
  if (failed.length) {
    report([`The fix's tests fail on the code before it, as they should (${failed.length}):`, ...failed.map((f) => `- ${f}`)]);
    return 0;
  }
  report([
    `::error::None of the tests in ${p.tests.join(', ')} fails on the code before this fix, so they would not have caught the bug. Add a test that fails without the fix (run it on the base branch to see), or, if no test can show it, label the pull request "${LABEL}" and say why.`,
  ]);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
