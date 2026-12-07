// Run the checks a pull request meets, before pushing:   npm run precheck [-- --base <ref>] [--body <file>]
//
// The same standing checks kept being skipped locally and failing on the pull request: tests put in
// a file that can't load on the base (#1000, then four times on 2026-12-04), the regular-expressions-
// from-data lint (#981, #913), change-file lines too long and fixes renumbered (#1043, #1045). This
// runs, in order, stopping at nothing so every problem shows at once:
//   1. the lint-like tests (regex from data, one way in, decisions, wording, popups, privacy, CSS order)
//      and the test files this branch adds or changes;
//   2. npm run typecheck:strict and npm run typecheck:tests;
//   3. node scripts/privacy-check.mjs;
//   4. the change-file check (scripts/changelog.mjs check <base>);
//   5. the fix-tests plan and check against the base (scripts/fix-tests.mjs), with the pull
//      request's description from --body (its "## Fix tests" section), when the branch has "Fixed:" lines.
// <base> is origin/staging unless --base says otherwise; fetch it first (git fetch origin staging).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

/** The checks in step 1 that run on every precheck. */
export const LINT_TESTS = [
  'tests/regex-from-data-lint.test.ts',
  'tests/single-entry-point.test.ts',
  'tests/decisions-folder.test.ts',
  'tests/decisions/',
  'tests/ui-text-lint.test.ts',
  'tests/popup-host-lint.test.ts',
  'tests/privacy-check.test.ts',
  'tests/css-order.test.ts',
];

/** The options: --base <ref> (origin/staging) and --body <file>. */
export function options(argv) {
  const value = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  return { base: value('--base') ?? 'origin/staging', body: value('--body') };
}

/** The test files among the changed paths (git diff --name-only), still there. */
export function changedTests(paths, exists = existsSync) {
  return paths.filter((p) => /^tests\/.*\.test\.(ts|tsx|mts|js|mjs)$/.test(p) && exists(p));
}

/** Whether a change file's diff adds a "Fixed:" line (so the fix-tests check has something to do). */
export function addsFixed(diff) {
  return diff.split('\n').some((l) => /^\+\s*fixed\s*:/i.test(l));
}

function step(name, cmd, args, env = {}) {
  console.log(`\n== ${name}\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  return r.status === 0 ? null : name;
}

export function main(argv = process.argv.slice(2)) {
  const { base, body } = options(argv);
  try { execFileSync('git', ['rev-parse', '--verify', '-q', base], { stdio: 'pipe' }); }
  catch { console.error(`No ${base} here: run git fetch origin staging (or pass --base <ref>).`); return 2; }
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
  const changed = git('diff', '--name-only', '--no-renames', `${base}...HEAD`).split('\n').filter(Boolean);
  const lints = LINT_TESTS.filter((t) => existsSync(t));
  const tests = [...new Set([...lints, ...changedTests(changed)])];
  const failed = [
    step('lint tests and the tests this branch changes', 'npx', ['vitest', 'run', ...tests]),
    step('strict type check', 'npm', ['run', '-s', 'typecheck:strict']),
    step('type check of the tests', 'npm', ['run', '-s', 'typecheck:tests']),
    step('privacy check', 'node', ['scripts/privacy-check.mjs']),
    step('change files', 'node', ['scripts/changelog.mjs', 'check', base]),
  ];
  const changeDiff = git('diff', `${base}...HEAD`, '--', 'changes/');
  if (addsFixed(changeDiff)) {
    const PR_BODY = body ? readFileSync(body, 'utf8') : '';
    if (!body) console.log('\n(No --body: the fix-tests check reads no "## Fix tests" section, as for a pull request without one.)');
    failed.push(step('fix tests: plan', 'node', ['scripts/fix-tests.mjs', 'plan', base], { PR_BODY }));
    failed.push(step('fix tests: each fix\'s test fails before it', 'node', ['scripts/fix-tests.mjs', 'check', base], { PR_BODY }));
  } else console.log('\n(No new "Fixed:" line: the fix-tests check has nothing to do.)');
  const bad = failed.filter(Boolean);
  console.log(bad.length ? `\nPrecheck: ${bad.length} failed: ${bad.join('; ')}.` : '\nPrecheck: everything passed.');
  return bad.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
