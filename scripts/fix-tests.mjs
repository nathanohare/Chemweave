// A fix's own tests must fail on the code before the fix: otherwise they would not have caught the
// bug, and can't catch it coming back.
//   node scripts/fix-tests.mjs plan <base> [labels]   says whether there is anything to check
//   node scripts/fix-tests.mjs check <base>           runs the check (after npm ci)
// <base> is the branch or commit the pull request merges into (HEAD^1 of the merge commit a pull
// request's run checks out; locally, origin/staging: the check starts from where the branch left
// it); labels are the pull request's, joined with commas. The Fix tests workflow
// (.github/workflows/fix-tests.yml) runs both on every pull request into staging.
//
// A pull request is a fix when a change file it adds or changes gains a "Fixed:" line
// (changes/README.md). The test files it adds or changes (tests/**/*.test.*) are then run twice:
// in a copy of the base commit with every file the pull request adds or changes under tests/, and
// in the pull request itself. At least one test must fail on the base and pass in the pull
// request. A test file that can't load on the base (it imports something the fix adds) proves
// nothing about the bug, so it is listed but doesn't count; nor does a test that fails on both.
// When no test counts, the check fails and lists what it saw. A fix that can't be tested this way
// (one that shows only in the real program, or in a workflow, or whose test needs the Office
// schemas or the ChemDraw library, which this job doesn't fetch, so those tests are skipped)
// carries the label "no failing test" instead, with the reason in the pull request. A fix that adds
// or changes no test file gets a warning, not a failure: whether it needs one is for the review.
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
/** How long one run of the tests may take; a run that takes longer on the base counts as failing there. */
const RUN_LIMIT_MS = 6 * 60_000;

/**
 * What to check, from the pull request's changed files.
 * @param {{ status: string, path: string }[]} changed  `git diff --name-status` of base...HEAD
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
  if (!tests.length) return { run: false, why: `This fix adds or changes no test file. If a test can show the bug, add or change one that fails on the code before the fix; if none can, label the pull request "${LABEL}".`, tests, copy, level: 'warning' };
  return { run: true, why: `A fix with ${tests.length} test file(s) to run on the code before it: ${tests.join(', ')}`, tests, copy, level: 'notice' };
}

/**
 * One run's outcome, from Vitest's JSON report: the tests by "file > name" with their status, and
 * the files that failed with no failed test (they could not load), with the first line of why.
 * @param {{ testResults?: { name: string, status: string, message?: string, assertionResults?: { fullName: string, status: string }[] }[] }} report
 * @param {string} root the folder the report's file names start with
 */
export function outcome(report, root) {
  /** @type {Map<string, string>} */
  const tests = new Map();
  /** @type {string[]} */
  const unloadable = [];
  for (const f of report.testResults ?? []) {
    const file = f.name.startsWith(root) ? f.name.slice(root.length).replace(/^[\\/]/, '') : f.name;
    const results = f.assertionResults ?? [];
    for (const a of results) tests.set(`${file} > ${a.fullName}`, a.status);
    if (f.status === 'failed' && !results.some((a) => a.status === 'failed')) unloadable.push(`${file} (${(f.message ?? '').split('\n')[0].slice(0, 200)})`);
  }
  return { tests, unloadable };
}

/**
 * The tests that show the bug: failed on the base, passed in the pull request.
 * @param {ReturnType<typeof outcome>} base
 * @param {ReturnType<typeof outcome>} head
 */
export function caught(base, head) {
  return [...base.tests].filter(([name, s]) => s === 'failed' && head.tests.get(name) === 'passed').map(([name]) => name);
}

const git = (args, cwd = '.') => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const show = (rev, path) => { try { return git(['show', `${rev}:${path}`]); } catch { return ''; } };

/** Where the pull request left `base` (the base itself on CI, where HEAD merges it). */
const forkPoint = (base, repo = '.') => git(['merge-base', base, 'HEAD'], repo).trim();

function changedFiles(base) {
  // -z: names as they are, without quoting
  const parts = git(['diff', '--name-status', '-z', '--no-renames', base, 'HEAD']).split('\0').filter(Boolean);
  /** @type {{ status: string, path: string }[]} */
  const out = [];
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i][0], path: parts[i + 1] });
  return out;
}

/** Runs the test files in `dir` with Vitest; a run over the time limit gives `timedOut`. */
function vitest(dir, tests, out, modules) {
  const r = spawnSync(process.execPath, [join(modules, 'vitest', 'vitest.mjs'), 'run', '--reporter=json', `--outputFile=${out}`, ...tests], {
    cwd: dir, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, CI: 'true' }, timeout: RUN_LIMIT_MS, killSignal: 'SIGKILL',
  });
  const timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGKILL';
  if (!timedOut && !existsSync(out)) throw new Error(`Vitest wrote no report in ${dir} (exit code ${r.status})`);
  return { timedOut, result: timedOut ? { tests: new Map(), unloadable: [] } : outcome(JSON.parse(readFileSync(out, 'utf8')), dir) };
}

/**
 * Runs the pull request's test files on the base commit and in the pull request.
 * @param {string} base
 * @param {string[]} tests
 * @param {string[]} copy
 */
export function runBoth(base, tests, copy, repo = '.') {
  const dir = mkdtempSync(join(tmpdir(), 'fix-tests-'));
  const tree = join(dir, 'base');
  const modules = resolve(repo, 'node_modules');
  try {
    git(['worktree', 'add', '--detach', '--quiet', tree, forkPoint(base, repo)], repo);
    for (const f of copy) {
      mkdirSync(dirname(join(tree, f)), { recursive: true });
      cpSync(join(repo, f), join(tree, f), { recursive: true });
    }
    // the pull request's packages (npm ci ran for it), and the files the install makes
    symlinkSync(modules, join(tree, 'node_modules'), 'junction');
    const pkg = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8'));
    if (pkg.scripts?.postinstall) {
      const r = spawnSync('npm', ['run', '-s', 'postinstall'], { cwd: tree, stdio: 'inherit', shell: process.platform === 'win32' });
      if (r.status !== 0) throw new Error('the base commit\'s postinstall failed');
    }
    // failing is what is wanted on the base, so neither exit code is used
    const onBase = vitest(tree, tests, join(dir, 'base.json'), modules);
    const onHead = vitest(resolve(repo), tests, join(dir, 'head.json'), modules);
    return { onBase, onHead };
  } finally {
    try { git(['worktree', 'remove', '--force', tree], repo); } catch { /* not added */ }
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Prints the lines; in Actions, also to the job's summary (without the annotation marks) and outputs. */
function report(lines, outputs = {}) {
  console.log(lines.join('\n'));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.map((l) => l.replace(/^::\w+::/, '')).join('\n\n') + '\n');
  if (process.env.GITHUB_OUTPUT) for (const [k, v] of Object.entries(outputs)) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`);
}

export function main(argv = process.argv.slice(2)) {
  const [cmd, base, labelText = ''] = argv;
  if (!['plan', 'check'].includes(cmd) || !base) {
    console.error('usage: node scripts/fix-tests.mjs plan|check <base> [labels]');
    return 2;
  }
  const labels = labelText.split(',').map((s) => s.trim()).filter(Boolean);
  const from = forkPoint(base);
  const p = plan(changedFiles(from), (f) => show('HEAD', f), (f) => show(from, f), labels);
  if (cmd === 'plan') {
    report([p.level === 'warning' ? `::warning::${p.why}` : p.why], { run: String(p.run) });
    return 0;
  }
  if (!p.run) { report([p.why]); return 0; }
  const { onBase, onHead } = runBoth(base, p.tests, p.copy);
  if (onHead.timedOut) {
    report([`::error::The fix's tests took over ${RUN_LIMIT_MS / 60_000} minutes in the pull request itself: ${p.tests.join(', ')}.`]);
    return 1;
  }
  const shown = caught(onBase.result, onHead.result);
  const notes = onBase.result.unloadable.length ? ['Could not load on the code before the fix (not counted: an import of something new says nothing about the bug):', ...onBase.result.unloadable.map((f) => `- ${f}`)] : [];
  if (onBase.timedOut) {
    report([`The fix's tests ran over ${RUN_LIMIT_MS / 60_000} minutes on the code before it and pass in the pull request: the old code hangs, as the bug would.`]);
    return 0;
  }
  if (shown.length) {
    report([`The fix's tests fail on the code before it and pass with the fix, as they should (${shown.length}):`, ...shown.map((f) => `- ${f}`), ...notes]);
    return 0;
  }
  report([
    `::error::No test in ${p.tests.join(', ')} fails on the code before this fix and passes with it, so none would have caught the bug. Add a test that fails without the fix (run it on the base branch to see), or, if no test can show it, label the pull request "${LABEL}" and say why.`,
    ...notes,
  ]);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main();
