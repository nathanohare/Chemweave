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
//      every reader is registered, the test files this branch adds or changes (committed or not,
//      and the tests of a changed helper), and the test files that read a file it changes as text or
//      list its folder, themselves or through a helper (#1458: a change to src/main.ts passed here
//      and failed nine such tests on GitHub);
//   2. npm run typecheck:strict and npm run typecheck:tests;
//   3. node scripts/privacy-check.mjs and node scripts/file-origin-check.mjs;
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
// It is not the whole test suite: a test that only imports a changed file of src/ runs on GitHub
// once the pull request is ready for review.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { callerTests, MAX_ARGS_LENGTH } from './apply-outside-patch.mjs';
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
  'tests/file-origin-check.test.ts',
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
  'tests/error-text-lint.test.ts',
  'tests/reader-budget-lint.test.ts',
  'tests/frozen-prints.test.ts',
  'tests/menu-shape.test.ts',
  'tests/menu-paths.test.ts',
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

const QUOTES = ['\'', '"', '`'];
const SWEEPS = /readdir|opendir|ls-files|import\.meta\.glob/;
const READS = /readFile|execFile|spawn|\?(?:raw|inline|url)\b/;

/** Whether `text` holds `part` in a string that ends with one of `ends`, where `starts` takes what is before it. */
function quoted(text, part, starts, ends) {
  if (!part) return false;
  for (let i = text.indexOf(part); i >= 0; i = text.indexOf(part, i + part.length)) {
    if (starts(text[i - 1], text[i - 2]) && ends.some((e) => text.startsWith(e, i + part.length))) return true;
  }
  return false;
}
/** A whole path: at the start of a string, or after a folder ('../src/main.ts'). */
const wholePath = (c) => QUOTES.includes(c) || c === '/';
/** A path under a folder held in a name: join(SRC, 'main.ts'), `${SRC}/main.ts`, SRC + '/main.ts'. */
const underName = (c, before) => QUOTES.includes(c) || (c === '/' && (before === '}' || QUOTES.includes(before)));
const FOLDER_ENDS = [...QUOTES, ...QUOTES.map((q) => `/${q}`)];

/**
 * A test's (or helper's) code, made into a question: does it read the file at this path as text?
 * It does when it reads, runs or lists files at all, and
 *  - names this one in a string, in one of the ways the tests do: 'src/main.ts', '../src/main.ts?raw'
 *    or `${root}/src/main.ts`; join('src', 'main.ts'); or its folder and the rest apart, as in
 *    join(SRC, 'ui', 'si-mode.ts') with SRC = join(__dirname, '..', 'src'), or readFileSync(`src/io/${f}`)
 *    called with 'docx-read.ts'; or
 *  - lists a folder the file is in (readdirSync and 'src'), or takes it in by import.meta.glob.
 * An import ('../src/main') has no extension, and a comment has no quotes round the path, so
 * neither counts. It can take in a test of a file of the same name in a folder below, or one that
 * lists another folder; one test too many is better than one missed.
 */
function reader(code) {
  const sweeps = SWEEPS.test(code);
  if (!sweeps && !READS.test(code)) return () => false;
  // join('src', 'main.ts') as 'src/main.ts'
  const texts = [code, code.replace(/['"`],\s*['"`]/g, '/')];
  // import.meta.glob('../src/ui/*.ts'): the folder before the first *
  const globs = /import\.meta\.glob/.test(code)
    ? [...code.matchAll(/['"`]([^'"`\n*]*)\*/g)].map((m) => m[1].replace(/^(?:\.{0,2}\/)+/, '')).filter(Boolean) : [];
  const listed = new Map();
  const lists = (folder) => {
    if (!listed.has(folder)) listed.set(folder, texts.some((t) => quoted(t, folder, wholePath, FOLDER_ENDS)));
    return listed.get(folder);
  };
  const one = (path) => {
    // (tests name 'README.md' for the notes in the folders of samples they walk: only one named from the root is the repository's)
    if (path === 'README.md') return texts.some((t) => /(?:\.\.\/|cwd\(\)\}?[/,]\s*|\b(?:root|repo)\}?[/,]\s*|readFile(?:Sync)?\()['"`]?README\.md['"`]/i.test(t));
    const parts = path.split('/');
    const folders = parts.slice(1).map((_, i) => [parts.slice(0, i + 1).join('/'), parts.slice(i + 1).join('/')]);
    if (globs.some((g) => path.startsWith(g))) return true;
    if (sweeps && folders.some(([folder]) => lists(folder))) return true;
    if (!code.includes(parts[parts.length - 1])) return false;
    if (texts.some((t) => quoted(t, path, wholePath, [...QUOTES, '?']))) return true;
    return folders.some(([folder, name]) => texts.some((t) => quoted(t, name, underName, [...QUOTES, '?']))
      && texts.some((t) => quoted(t, folder, wholePath, [...FOLDER_ENDS, '/${'])));
  };
  return (path) => {
    const p = path.split('/').filter(Boolean).join('/');
    // (a test names a file beside it without tests/: join(__dirname, 'fixtures/a.json'))
    return !!p && (one(p) || (p.startsWith('tests/') && one(p.slice('tests/'.length))));
  };
}

/** Whether a test's code reads the file at `path` as text (see reader above). */
export function readsAsText(code, path) {
  return reader(code)(path);
}

/** Every script and every file of code under tests/, path -> code. */
function testSources() {
  const out = {};
  for (const dir of ['tests', 'scripts']) {
    for (const f of readdirSync(dir, { recursive: true })) {
      const p = `${dir}/${String(f).replaceAll('\\', '/')}`;
      if (/\.(m?[jt]s|tsx)$/.test(p) && !/\.d\.m?ts$|\/node_modules\//.test(p)) out[p] = readFileSync(p, 'utf8');
    }
  }
  return out;
}

/**
 * The test files that read one of the changed files as text (src/main.ts, index.html, a
 * stylesheet, a workflow, a sample ...), whether it was edited or deleted, themselves or through a
 * helper in tests/ or a script they import, and those that import a changed helper or script.
 * `sources` holds the code of the tests, helpers and scripts by path.
 */
export function readingTests(paths, sources = testSources()) {
  const changed = new Set(paths);
  const reading = Object.keys(sources).filter((f) => {
    if (changed.has(f)) return true;
    const reads = reader(sources[f]);
    return paths.some((p) => reads(p));
  });
  return callerTests(reading, sources).filter((f) => !changed.has(f));
}

/** The paths in what git gives with -z (as they are, without quotes); `skip` characters before each. */
export function pathsOf(text, skip = 0) {
  return text.split('\0').map((l) => l.slice(skip)).filter(Boolean);
}

/** The test files in groups short enough for a command line (Windows takes 32,767 characters). */
export function batches(tests, most = MAX_ARGS_LENGTH) {
  const out = [[]];
  let length = 0;
  for (const t of tests) {
    if (length + t.length + 1 > most && out[out.length - 1].length) { out.push([]); length = 0; }
    out[out.length - 1].push(t);
    length += t.length + 1;
  }
  return out;
}

/** Vitest's program, found from this file, so a worktree whose node_modules is in a folder above works too. */
export function vitestProgram() {
  return join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');
}

/** The last line: how it went, and that this was not the whole test suite. */
export function lastLine(bad, fixTests = false) {
  const how = bad.length ? `${bad.length} failed: ${bad.join('; ')}.` : 'every check here passed.';
  const ran = ['the lint tests', 'the hostile-input registration check', 'the tests this branch changes', 'the tests that read or list files it changes', ...(fixTests ? ['its fix tests'] : [])];
  return `Precheck: ${how} The only tests run were ${ran.slice(0, -1).join(', ')} and ${ran[ran.length - 1]}, not the whole suite (npm test), which GitHub runs once the pull request is ready for review.`;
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
  // (npx and npm need a shell on Windows; node doesn't, and a shell's command line there stops at
  // 8,191 characters, which the list of tests can pass)
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' && cmd !== 'node' });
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
  const committed = pathsOf(git('diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`));
  const uncommitted = pathsOf(git('status', '--porcelain', '--untracked-files=all', '--no-renames', '-z'), 3);
  const changed = [...new Set([...committed, ...uncommitted])];
  const own = [...new Set([...LINT_TESTS, ...changedTests(changed)])];
  const reading = readingTests(changed).filter((t) => !own.some((o) => t === o || (o.endsWith('/') && t.startsWith(o))));
  const tests = [...own, ...reading];
  if (reading.length) console.log(`\n${reading.length} more test file${reading.length === 1 ? ' reads or lists' : 's read or list'} files this branch changes, and run${reading.length === 1 ? 's' : ''} too.`);
  const hostileChanged = tests.includes(HOSTILE[0]);
  const vitest = vitestProgram();
  const failed = [
    fresh,
    ...batches(tests).map((some, i, all) => step(`lint tests, the tests this branch changes and the tests that read files it changes${all.length > 1 ? ` (${i + 1} of ${all.length})` : ''}`, 'node', [vitest, 'run', ...some])),
    hostileChanged ? null : step('every reader registered for hostile input', 'node', [vitest, 'run', HOSTILE[0], '-t', HOSTILE[1]]),
    step('strict type check', 'npm', ['run', '-s', 'typecheck:strict']),
    step('type check of the tests', 'npm', ['run', '-s', 'typecheck:tests']),
    step('privacy check', 'node', ['scripts/privacy-check.mjs']),
    step('file origin: none made by a commercial program', 'node', ['scripts/file-origin-check.mjs']),
    step('change files', 'node', ['scripts/changelog.mjs', 'check', base, labels]),
    step('change files: the app\'s wording in the lines added', 'node', ['scripts/change-wording-check.mjs', base]),
    step('R8: a source for each expected SMILES and mass the tests gain', 'node', ['scripts/smiles-citation-check.mjs', base]),
    step('commit identities: no placeholder author, committer or co-author address', 'node', ['scripts/commit-identity-check.mjs', base]),
    step('duplicates: no new function or word list copies one already in src/', 'node', ['scripts/duplicate-check.mjs', base]),
    step('frozen prints: none edited or deleted', 'node', ['scripts/frozen-check.mjs', base]),
  ];
  const changeDiff = git('diff', `${base}...HEAD`, '--', 'changes/');
  const fixTests = addsFixed(changeDiff);
  if (fixTests) {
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
  console.log(`\n${lastLine(bad, fixTests)}`);
  return bad.length ? 1 : 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
