// Run the checks a pull request meets, before pushing:
//   npm run precheck [-- --base <ref>] [--body <file>] [--labels <label,label>]
//
// The same standing checks kept being skipped locally and failing on the pull request: tests put in
// a file that can't load on the base (#1000, then four times on 2026-12-04), the regular-expressions-
// from-data lint (#981, #913), change-file lines too long and fixes renumbered (#1043, #1045). This
// runs, in order, stopping at nothing so every problem shows at once:
//   0. that the base here is the remote's (a stale base after a rebase lets fix tests pass that fail on the new one);
//   1. the lint-like tests (regex from data, one way in, decisions, wording, popups, privacy, CSS order,
//      old WebKit, the I/O and parity lists, undo for every command, backtracking regular
//      expressions, readers' budgets, frozen prints), the hostile-input check that
//      every reader is registered, and the test files this branch adds or changes (committed or not,
//      and the tests of a changed helper);
//   2. npm run typecheck:strict and npm run typecheck:tests;
//   3. node scripts/privacy-check.mjs;
//   4. the change-file check (scripts/changelog.mjs check <base> <labels>), the UI wording rules on
//      the change-file lines the branch adds (scripts/change-wording-check.mjs), the R8 check that an
//      expected SMILES or mass the tests gain names its source (scripts/smiles-citation-check.mjs),
//      and the check that the branch's commits name no placeholder address
//      (scripts/commit-identity-check.mjs), the duplicate-code check (scripts/duplicate-check.mjs)
//      and the check that no frozen print was edited or deleted (scripts/frozen-check.mjs);
//   5. the fix-tests plan and check against the base (scripts/fix-tests.mjs), with the pull
//      request's description from --body (its "## Fix tests" section), when the branch has "Fixed:" lines.
// <base> is origin/staging unless --base says otherwise; fetch it first (git fetch origin staging).
// Without --body, a PR_BODY already set in the shell is used.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

/** The checks in step 1 that run on every precheck. */
export const LINT_TESTS = [
  'tests/regex-from-data-lint.test.ts',
  'tests/single-entry-point.test.ts',
  'tests/loop-bounds-lint.test.ts',
  'tests/decisions-folder.test.ts',
  'tests/decisions/',
  'tests/ui-text-lint.test.ts',
  'tests/popup-host-lint.test.ts',
  'tests/system-questions-lint.test.ts',
  'tests/privacy-check.test.ts',
  'tests/css-order.test.ts',
  'tests/focus-outline.test.ts',
  'tests/old-webkit.test.ts',
  'tests/io-min-max.test.ts',
  'tests/io-push-spread-lint.test.ts',
  'tests/end-trim-lint.test.ts',
  'tests/parity.test.ts',
  'tests/native-fixes-parity.test.ts',
  'tests/font-group-parity.test.ts',
  'tests/undo-every-command.test.ts',
  'tests/undo-one-step.test.ts',
  'tests/redos-lint.test.ts',
  'tests/reader-budget-lint.test.ts',
  'tests/frozen-prints.test.ts',
];

/** The hostile-input test whose first check (every reader registered) runs on every precheck. */
export const HOSTILE = ['tests/hostile-input.test.ts', 'every exported text reader is registered'];

/** The options: --base <ref> (origin/staging), --body <file>, --labels <a,b>; with = or a space. */
export function options(argv) {
  const o = { base: 'origin/staging', body: undefined, labels: '' };
  const names = { '--base': 'base', '--body': 'body', '--labels': 'labels' };
  for (let i = 0; i < argv.length; i++) {
    const [flag, eq] = argv[i].split(/=(.*)/s);
    const key = names[flag];
    if (!key) throw new Error(`unknown argument ${argv[i]} (the options are --base, --body and --labels)`);
    const v = eq ?? argv[++i];
    if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
    o[key] = v;
  }
  return o;
}

/**
 * The test files to run for the changed paths: changed test files still there, and the test of a
 * changed helper (tests/x.ts runs tests/x.test.ts).
 */
export function changedTests(paths, exists = existsSync) {
  const out = new Set();
  for (const p of paths) {
    if (/^tests\/.*\.test\.(ts|tsx|mts|js|mjs)$/.test(p)) { if (exists(p)) out.add(p); continue; }
    const m = /^(tests\/.*)\.(ts|mts|mjs|js)$/.exec(p);
    if (m && exists(`${m[1]}.test.ts`)) out.add(`${m[1]}.test.ts`);
  }
  return [...out];
}

/** Whether a change file's diff adds a "Fixed:" line (so the fix-tests check has something to do). */
export function addsFixed(diff) {
  return diff.split('\n').some((l) => /^\+\s*fixed\s*:/i.test(l));
}

/**
 * Whether the base here is behind the remote's: after a rebase onto a staging that has moved on,
 * the fix-tests check run against the old base can pass a test that fails on the new one.
 * `remote` is the hash `git ls-remote` gives, or null when the remote couldn't be asked.
 */
export function staleBase(local, remote) {
  return !!remote && !!local && remote !== local;
}

/** The base's hash at its remote (origin/staging: refs/heads/staging at origin), or null when it isn't a remote branch or the remote can't be reached. */
function remoteHash(base) {
  const m = /^([^/]+)\/(.+)$/.exec(base);
  if (!m) return null;
  try {
    const out = execFileSync('git', ['ls-remote', m[1], `refs/heads/${m[2]}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });
    return out.split(/\s/)[0] || null;
  } catch { return null; }
}

function step(name, cmd, args, env = {}) {
  console.log(`\n== ${name}\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  return r.status === 0 ? null : name;
}

export function main(argv = process.argv.slice(2)) {
  let o;
  try { o = options(argv); } catch (e) { console.error(`${e.message}\nusage: npm run precheck -- [--base <ref>] [--body <file>] [--labels <label,label>]`); return 2; }
  const { base, body, labels } = o;
  if (body && !existsSync(body)) { console.error(`No file ${body} (--body).`); return 2; }
  const missing = [...LINT_TESTS, HOSTILE[0]].filter((t) => !existsSync(t));
  if (missing.length) { console.error(`Precheck lists test files that aren't there: ${missing.join(', ')}. Update LINT_TESTS in scripts/precheck.mjs.`); return 2; }
  try { execFileSync('git', ['rev-parse', '--verify', '-q', base], { stdio: 'pipe' }); }
  catch { console.error(`No ${base} here: run git fetch origin staging (or pass --base <ref>).`); return 2; }
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
  const remote = remoteHash(base), local = git('rev-parse', base).trim();
  const fresh = staleBase(local, remote) ? 'fresh base' : null;
  if (fresh) console.error(`\n${base} here (${local.slice(0, 9)}) is not the remote's (${remote.slice(0, 9)}): run git fetch, rebase or merge, and run precheck again, so the checks and fix tests run against the base the pull request will merge into.`);
  else if (!remote && base.includes('/')) console.log(`\n(Couldn't ask the remote for ${base}; the checks run against the one here.)`);
  const committed = git('diff', '--name-only', '--no-renames', `${base}...HEAD`).split('\n');
  const uncommitted = git('status', '--porcelain', '--untracked-files=all').split('\n').map((l) => l.slice(3).replace(/^.* -> /, ''));
  const changed = [...committed, ...uncommitted].filter(Boolean);
  const tests = [...new Set([...LINT_TESTS, ...changedTests(changed)])];
  const hostileChanged = tests.includes(HOSTILE[0]);
  const failed = [
    fresh,
    step('lint tests and the tests this branch changes', 'npx', ['vitest', 'run', ...tests]),
    hostileChanged ? null : step('every reader registered for hostile input', 'npx', ['vitest', 'run', HOSTILE[0], '-t', HOSTILE[1]]),
    step('strict type check', 'npm', ['run', '-s', 'typecheck:strict']),
    step('type check of the tests', 'npm', ['run', '-s', 'typecheck:tests']),
    step('privacy check', 'node', ['scripts/privacy-check.mjs']),
    step('change files', 'node', ['scripts/changelog.mjs', 'check', base, labels]),
    step('change files: the app\'s wording in the lines added', 'node', ['scripts/change-wording-check.mjs', base]),
    step('R8: a source for each expected SMILES and mass the tests gain', 'node', ['scripts/smiles-citation-check.mjs', base]),
    step('commit identities: no placeholder author, committer or co-author address', 'node', ['scripts/commit-identity-check.mjs', base]),
    step('duplicates: no new function or word list copies one already in src/', 'node', ['scripts/duplicate-check.mjs', base]),
    step('frozen prints: none edited or deleted', 'node', ['scripts/frozen-check.mjs', base]),
  ];
  const changeDiff = git('diff', `${base}...HEAD`, '--', 'changes/');
  if (addsFixed(changeDiff)) {
    // (the fix tests run against where the branch left the base: a base fetched but not merged in
    // would test each fix against older code than the pull request merges into)
    let inBase = true;
    try { execFileSync('git', ['merge-base', '--is-ancestor', base, 'HEAD'], { stdio: 'ignore' }); } catch { inBase = false; }
    if (!inBase) { console.error(`\nThe branch doesn't hold the newest ${base}: merge or rebase it in, so the fix tests run against the code the pull request merges into.`); failed.push('fix tests: base merged in'); }
    const PR_BODY = body ? readFileSync(body, 'utf8') : (process.env.PR_BODY ?? '');
    if (!body && !process.env.PR_BODY) console.log('\n(No --body: the fix-tests check reads no "## Fix tests" section, as for a pull request without one.)');
    failed.push(step('fix tests: plan', 'node', ['scripts/fix-tests.mjs', 'plan', base], { PR_BODY }));
    failed.push(step('fix tests: each fix\'s test fails before it', 'node', ['scripts/fix-tests.mjs', 'check', base], { PR_BODY }));
  } else console.log('\n(No new "Fixed:" line: the fix-tests check has nothing to do.)');
  const bad = failed.filter(Boolean);
  console.log(bad.length ? `\nPrecheck: ${bad.length} failed: ${bad.join('; ')}.` : '\nPrecheck: everything passed.');
  return bad.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
