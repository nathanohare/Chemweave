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
// (changes/README.md). Each new "Fixed:" line is one fix, numbered 1, 2, 3... in order (change
// files by path, then the order in the file). The test files the pull request adds or changes
// (tests/**/*.test.*) are run twice: in a copy of the base commit with every file the pull request
// adds or changes under tests/, and in the pull request itself. A test that fails on the base and
// passes in the pull request shows the bug; a test file that can't load on the base (it imports
// something the fix adds) proves nothing, so it is listed but doesn't count; nor does a test that
// fails on both.
//
// Which test shows which fix is said in the pull request's description, in a "## Fix tests"
// section with one line per fix: "1. tests/a.test.ts > full test name; tests/b.test.ts > another"
// (a test's name as Vitest reports it, or the start of one: a describe block's name covers every
// test in it), or "2. no failing test: the reason" for a fix no test can show (one that shows only
// in the real program, or in a workflow, or whose test needs the Office schemas or the ChemDraw
// library, which this job doesn't fetch, so those tests are skipped). Each fix that names tests
// needs at least one of them to fail on the base and pass in the pull request; the report lists,
// for each fix, the tests that showed it. Before, one test failing before the fix was enough for a
// whole pull request, however many fixes it carried (the reviews of 2026-11-30 found about 190 bugs
// in ten large fix pull requests, most of the fixes untested).
// A fix needs a test of its own: a reference to a whole test file is refused (it could stand in
// for any number of fixes), two fixes shown by exactly the same tests fail (one test that really
// shows two fixes means one "Fixed:" line, or a reason for one of them), and so does a reference
// that matches no test that ran, even when another reference of the same fix matched. A "Fixed:"
// line is read the way scripts/changelog.mjs reads it (outside HTML comments, any case, indented).
// When the base's run goes over the time limit, with a section each test file is run on the base
// by itself (each within the limit, all together within twice it): a file that still hangs
// there shows the bug with its passing tests, and the other files are judged as usual.
//   - one fix and no "Fix tests" section: as before, any one test that shows a bug will do
//   - two or more fixes and no section, or a section that doesn't match the fixes (a number missing,
//     repeated or too big, a reason or a test left out): the plan fails, before anything is installed
//   - every fix says "no failing test": nothing to run, and the report lists the reasons
//   - the label "no failing test" on the pull request: the whole check is skipped
// (One fix and no section: a base run over the limit shows the bug, as before.)
// A fix that adds or changes no test file (one fix, no section) gets a warning, not a failure:
// whether it needs one is for the review.
//
// Size: a pull request with more than SPLIT_AT new "Fixed:" lines gets a warning (never a
// failure, label or not) to split it: reviewers, people or models, catch less as a diff grows.
// The pull request's description reaches the plan and the check in the PR_BODY variable (the
// workflow passes it as an environment variable, never inside the command).
//
// Why (2026-11-30): "Test too weak" was the second most common cause in the Lessons log: tests
// added with a fix that passed on the old code too, so they never showed the bug.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { isMain } from './is-main.mjs';
// the change files' own reader, so a "Fixed:" line is counted the way the changelog counts it
import { withoutComments } from './changelog.mjs';

export const LABEL = 'no failing test';
/** A pull request with more new "Fixed:" lines than this is told to split (a warning, never a failure). */
export const SPLIT_AT = 25;
const TEST_FILE = /^tests\/.+\.test\.(ts|tsx|mts|js|mjs)$/;
const CHANGE_FILE = /^changes\/(?!README\.md$)[^/]+\.md$/;
/** How long one run of the tests may take; a run that takes longer on the base counts as failing there. */
const RUN_LIMIT_MS = 6 * 60_000;
/** The change file's "Fixed:" lines as scripts/changelog.mjs reads them: outside HTML comments, trimmed, any case. */
const fixedLines = (t) => withoutComments(t).split(/\r?\n/).map((l) => l.trim()).filter((l) => /^fixed:/i.test(l));
const shortFix = (t, n = 80) => { const s = t.replace(/^fixed:\s*/i, '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };

/**
 * The fixes a pull request adds, as the text of their "Fixed:" lines, in order: change files by
 * path, then the order in each file. A line is new when the pull request's copy of the file has
 * it more often than the base's (so a moved line isn't new). A file that only rewords its Fixed
 * lines adds none (it gains no line); one that gains n lines and rewords others gives its last n.
 * @param {{ status: string, path: string }[]} changed
 * @param {(path: string) => string} atHead  a file's text in the pull request ('' if none)
 * @param {(path: string) => string} atBase  a file's text in the base ('' if none)
 * @returns {string[]}
 */
export function newFixes(changed, atHead, atBase) {
  const out = [];
  for (const path of changed.filter((c) => c.status !== 'D' && CHANGE_FILE.test(c.path)).map((c) => c.path).sort()) {
    const head = fixedLines(atHead(path));
    const old = new Map();
    for (const l of fixedLines(atBase(path))) old.set(l, (old.get(l) ?? 0) + 1);
    const added = head.filter((l) => { const k = old.get(l) ?? 0; if (k) old.set(l, k - 1); return !k; });
    const gain = head.length - fixedLines(atBase(path)).length;
    if (gain > 0) out.push(...added.slice(-gain));
  }
  return out;
}

/** A reference as the author wrote it, without the backticks around it (a backtick that ends a test's name stays). */
function unwrap(ref) {
  // `tests/a.test.ts` > `name`  (each part wrapped, a name of several parts too)
  const parts = /^`([^`]+)` > ([^]*)$/.exec(ref);
  if (parts) return `${parts[1]} > ${/^`[^]*`$/.test(parts[2]) ? parts[2].replace(/` > `/g, ' > ').slice(1, -1) : parts[2]}`;
  // `tests/a.test.ts > name`  (the whole reference wrapped)
  return ref.length > 2 && /^`[^]*`$/.test(ref) ? ref.slice(1, -1) : ref;
}

/**
 * The "## Fix tests" section of a pull request's description: one entry per line, "N. ref[; ref]"
 * or "N. no failing test: reason" (a list marker, "- [x] ", or bold, "**3.**", may come before the
 * number; HTML comments are ignored; a blank section counts as none). The heading may be of any
 * level, bold, or end in a colon; the section ends at the next heading of level 1 or 2.
 * @param {string} body
 * @returns {{ found: boolean, entries: { n: number, refs: string[], reason: string | null }[], errors: string[] }}
 */
export function parseFixTests(body) {
  const lines = withoutComments(body.replace(/\r\n?/g, '\n')).split('\n');
  const from = lines.findIndex((l) => /^#{1,6}\s+(\*\*|__)?fix tests:?(\*\*|__)?:?\s*#*\s*$/i.test(l));
  if (from < 0) return { found: false, entries: [], errors: [] };
  const rest = lines.slice(from + 1);
  const to = rest.findIndex((l) => /^#{1,2}\s/.test(l));
  const section = (to < 0 ? rest : rest.slice(0, to)).filter((l) => l.trim());
  if (!section.length) return { found: false, entries: [], errors: [] };
  const entries = [];
  const errors = [];
  for (const line of section) {
    const m = /^\s*(?:[-*+]\s+(?:\[[ xX]\]\s*)?)?(?:\*\*|__)?(\d+)(?:[.)](?:\*\*|__)?|(?:\*\*|__)[.)]?)\s*(.*)$/.exec(line);
    if (!m) continue; // any other line is the author's own words
    const n = Number(m[1]);
    const text = m[2].trim();
    if (entries.some((e) => e.n === n)) { errors.push(`Fix ${n} is listed more than once.`); continue; }
    const none = /^no failing test\s*:\s*(.*)$/i.exec(text);
    if (none) {
      const reason = none[1].trim();
      if (!reason) errors.push(`Fix ${n} says "no failing test" without saying why.`);
      entries.push({ n, refs: [], reason });
      continue;
    }
    // a test's name may hold a ";", so a new reference starts only where "tests/" does
    const refs = text.split(/;\s*(?=`?tests\/)/).map((r) => unwrap(r.trim()).trim()).filter(Boolean);
    if (!refs.length) errors.push(`Fix ${n} names no test and gives no reason: write "tests/<file> > <test name>" or "no failing test: <reason>".`);
    for (const r of refs) {
      if (!r.startsWith('tests/')) errors.push(`Fix ${n}: "${r}" doesn't start with a test file path ("tests/<file> > <test name>").`);
      else if (!r.includes(' > ')) errors.push(`Fix ${n}: "${r}" names a whole test file, which could stand in for many fixes: name the test ("tests/<file> > <test name>").`);
    }
    entries.push({ n, refs, reason: null });
  }
  return { found: true, entries, errors };
}

/** The mistakes in a "Fix tests" section, given the fixes it should cover ([] when it is right). */
function sectionErrors(fixes, parsed) {
  if (!parsed.found) return [`This pull request adds ${fixes.length} fixes but its description has no "## Fix tests" section saying which test shows each one.`];
  const errors = [...parsed.errors];
  for (const e of parsed.entries) if (e.n < 1 || e.n > fixes.length) errors.push(`"Fix tests" lists fix ${e.n}, but the pull request adds only ${fixes.length} "Fixed:" line(s).`);
  let hinted = 0;
  for (let n = 1; n <= fixes.length; n++) if (!parsed.entries.some((e) => e.n === n)) errors.push(`"Fix tests" has no line for fix ${n}: ${shortFix(fixes[n - 1])}${hinted++ ? '' : ' (each line must start with its fix number, such as "1. tests/..." or "1. no failing test: ...")'}`);
  return errors;
}

/** The numbered fixes and a section to paste into the description. */
const fixList = (fixes) => fixes.map((f, i) => `${i + 1}. ${shortFix(f)}`);
const template = (fixes) => ['## Fix tests', '', ...fixes.map((_, i) => `${i + 1}. tests/<file>.test.ts > <full test name>   (or: ${i + 1}. no failing test: <why>)`)];

/**
 * What to check, from the pull request's changed files.
 * @param {{ status: string, path: string }[]} changed  `git diff --name-status` of base...HEAD
 * @param {(path: string) => string} atHead  a file's text in the pull request ('' if none)
 * @param {(path: string) => string} atBase  a file's text in the base ('' if none)
 * @param {string[]} labels
 * @param {string} body  the pull request's description
 * @returns {{ run: boolean, why: string, details: string[], warnings: string[], errors: string[], tests: string[], copy: string[], level: 'notice' | 'warning', fixes: string[], entries: { n: number, refs: string[], reason: string | null }[] }}
 *   errors: the plan fails when there are any; warnings: shown whatever else happens; entries: what
 *   the description says about each fix (empty: no section, any one test that shows a bug will do)
 */
export function plan(changed, atHead, atBase, labels, body = '') {
  const kept = changed.filter((c) => c.status !== 'D');
  const fixes = newFixes(changed, atHead, atBase);
  const tests = kept.map((c) => c.path).filter((p) => TEST_FILE.test(p)).sort();
  const copy = kept.map((c) => c.path).filter((p) => p.startsWith('tests/')).sort();
  const warnings = fixes.length > SPLIT_AT ? [`This pull request has ${fixes.length} fixes. Split it into pull requests of about ${SPLIT_AT} fixes or fewer, each reviewed on its own: reviewers catch less as a diff grows (docs/developers.md, Rules for changes).`] : [];
  const out = { run: false, details: [], warnings, errors: [], tests, copy, level: 'notice', fixes, entries: [] };
  if (!fixes.length) return { ...out, why: 'Not a fix (no change file gains a "Fixed:" line): nothing to check.' };
  if (labels.includes(LABEL)) return { ...out, why: `A fix labeled "${LABEL}": not checked (the pull request says why).` };
  const parsed = parseFixTests(body);
  if (fixes.length > 1 || parsed.found) {
    const errors = sectionErrors(fixes, parsed);
    if (errors.length) {
      return { ...out, errors, why: errors[0], details: ['The fixes (numbered as in "Fixed:" lines of the change files, by file name, then in order):', ...fixList(fixes), '', 'Add this to the pull request\'s description (one line per fix: the tests that fail without the fix, or why none can):', '', ...template(fixes)] };
    }
    const entries = [...parsed.entries].sort((a, b) => a.n - b.n);
    const untested = entries.filter((e) => e.reason !== null);
    if (untested.length === entries.length) {
      return { ...out, entries, why: `Every fix (${fixes.length}) says why no test can show it: nothing to run.`, details: untested.map((e) => `- Fix ${e.n} (${shortFix(fixes[e.n - 1], 60)}): untested: ${e.reason}`) };
    }
    if (!tests.length) {
      const why = '"Fix tests" names tests, but this pull request adds or changes no test file, so none is run. Add the test to the pull request, or say "no failing test: <why>" for the fix.';
      return { ...out, entries, errors: [why], why };
    }
    return { ...out, run: true, entries, why: `${fixes.length} fix(es), each with its test or its reason; ${tests.length} test file(s) to run on the code before them: ${tests.join(', ')}` };
  }
  if (!tests.length) return { ...out, level: 'warning', why: `This fix adds or changes no test file. If a test can show the bug, add or change one that fails on the code before the fix; if none can, label the pull request "${LABEL}".` };
  return { ...out, run: true, why: `A fix with ${tests.length} test file(s) to run on the code before it: ${tests.join(', ')}` };
}

/**
 * Which tests show which fix. A test reference is a test's name as `outcome` writes it ("file >
 * full name"; Vitest joins a describe block's name and the test's with spaces, and " > " in their
 * place is read the same, unless a real name has " > " in it, which is tried first) or the start of
 * one: a describe block covers every test in it. A fix needs a test of its own: two fixes shown by
 * exactly the same tests fail, and so does a reference that matches no test that ran, even when
 * another reference of the same fix matched.
 * @param {string[]} fixes  the "Fixed:" lines
 * @param {{ n: number, refs: string[], reason: string | null }[]} entries
 * @param {string[]} caughtNames  the tests that failed on the base and pass in the pull request
 * @param {string[]} ranNames  every test that ran in the pull request
 * @param {string[] | null} testFiles  the test files that were run (null: don't check the files)
 * @returns {{ rows: { n: number, text: string, status: 'shown' | 'untested' | 'failed', tests: string[], reason: string }[], errors: string[], warnings: string[] }}
 */
export function perFix(fixes, entries, caughtNames, ranNames = caughtNames, testFiles = null) {
  const flat = (ref) => { const i = ref.indexOf(' > '); return i < 0 ? ref : ref.slice(0, i + 3) + ref.slice(i + 3).split(' > ').join(' '); };
  const starts = (r, name) => name === r || (name.startsWith(r) && name[r.length] === ' ');
  /** the tests a reference covers, read as written, or else with " > " as a space */
  const covered = (ref, names) => { const raw = names.filter((t) => starts(ref, t)); return raw.length ? raw : names.filter((t) => starts(flat(ref), t)); };
  const rows = [];
  const errors = [];
  const warnings = [];
  fixes.forEach((fix, i) => {
    const n = i + 1;
    const text = shortFix(fix, 60);
    const e = entries.find((x) => x.n === n);
    if (!e) { rows.push({ n, text, status: 'failed', tests: [], reason: 'no line in "Fix tests"' }); errors.push(`Fix ${n} (${text}) has no line in "Fix tests".`); return; }
    if (e.reason !== null) { rows.push({ n, text, status: 'untested', tests: [], reason: e.reason }); return; }
    const shown = [];
    const problems = [];
    let lost = false;
    for (const ref of e.refs) {
      const file = ref.split(' > ')[0];
      if (testFiles && !testFiles.includes(file)) warnings.push(`Fix ${n}: ${file} is not a test file this pull request adds or changes, so it is not run here.`);
      if (!ref.includes(' > ')) { lost = true; problems.push(`"${ref}" names a whole test file, which could stand in for many fixes: name the test`); continue; }
      const ran = covered(ref, ranNames);
      if (!ran.length) { lost = true; problems.push(`"${ref}" matches no test that ran (a typo, a renamed test, or a file that isn't run here)`); continue; }
      const hit = covered(ref, caughtNames);
      for (const t of hit) if (!shown.includes(t)) shown.push(t);
      if (!hit.length) problems.push(`"${ref}" matches ${ran.length} test(s), but none fails on the code before the fix and passes with it`);
    }
    if (shown.length && !lost) { rows.push({ n, text, status: 'shown', tests: shown, reason: '' }); return; }
    rows.push({ n, text, status: 'failed', tests: [], reason: problems.join('; ') });
    errors.push(`Fix ${n} (${text}): ${problems.join('; ')}.`);
  });
  // a test of its own for each fix: the same tests for two fixes show neither separately
  const groups = new Map();
  for (const r of rows) if (r.status === 'shown') groups.set([...r.tests].sort().join('\n'), [...(groups.get([...r.tests].sort().join('\n')) ?? []), r]);
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const nums = group.map((r) => r.n);
    errors.push(`Fixes ${nums.join(', ')} are shown by exactly the same test(s): each fix needs its own failing test. If one test really shows several fixes, combine them into one "Fixed:" line, or give all but one a "no failing test: <why>" reason.`);
    for (const r of group) { r.status = 'failed'; r.reason = 'the same tests as fix ' + nums.filter((x) => x !== r.n).join(', ') + ' (each fix needs its own)'; }
  }
  return { rows, errors, warnings };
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
 * The tests that show the bug: failed on the base, passed in the pull request. A test file that
 * hung on the base (`hung`, the files' paths) shows it with every test that passes in the pull
 * request: the old code hangs, as the bug would.
 * @param {ReturnType<typeof outcome>} base
 * @param {ReturnType<typeof outcome>} head
 * @param {string[]} hung
 */
export function caught(base, head, hung = []) {
  const failed = [...base.tests].filter(([name, s]) => s === 'failed' && head.tests.get(name) === 'passed').map(([name]) => name);
  const stuck = [...head.tests].filter(([name, s]) => s === 'passed' && hung.some((f) => name.startsWith(`${f} > `))).map(([name]) => name);
  return [...new Set([...failed, ...stuck])];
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
function vitest(dir, tests, out, modules, limitMs = RUN_LIMIT_MS, config = /** @type {string | undefined} */ (undefined)) {
  const r = spawnSync(process.execPath, [join(modules, 'vitest', 'vitest.mjs'), 'run', ...(config ? ['--config', config] : []), '--reporter=json', `--outputFile=${out}`, ...tests], {
    cwd: dir, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, CI: 'true' }, timeout: limitMs, killSignal: 'SIGKILL',
  });
  const timedOut = r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGKILL';
  if (!timedOut && !existsSync(out)) throw new Error(`Vitest wrote no report in ${dir} (exit code ${r.status})`);
  return { timedOut, result: timedOut ? { tests: new Map(), unloadable: [] } : outcome(JSON.parse(readFileSync(out, 'utf8')), dir) };
}

/**
 * Runs the pull request's test files on the base commit and in the pull request. When the base's
 * run goes over the time limit and `split` is set, each file is run on the base by itself (each
 * within the limit, all together within twice it), to tell which file hangs: `onBase.hung`
 * lists the files that did, `onBase.skipped` those the time ran out before, and `onBase.result`
 * holds what the other files did.
 * @param {string} base
 * @param {string[]} tests
 * @param {string[]} copy
 * @param {string} repo
 * @param {{ limitMs?: number, split?: boolean }} opts
 */
export function runBoth(base, tests, copy, repo = '.', { limitMs = RUN_LIMIT_MS, split = false } = {}) {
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
    // Vite refuses files outside the base tree, and the linked packages live in the pull request's
    // folder, so a test that loads a font or other package file (?url) would not load on the base
    // at all and could never show its fix: let the base's run read the packages too
    const config = existsSync(join(tree, 'vitest.config.ts')) ? join(tree, 'vitest.fix-tests.config.mjs') : undefined;
    if (config) writeFileSync(config, `import { mergeConfig } from 'vitest/config';\nimport base from './vitest.config';\nexport default mergeConfig(base, { server: { fs: { allow: [${JSON.stringify(tree)}, ${JSON.stringify(realpathSync(modules))}] } } });\n`);
    const pkg = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8'));
    if (pkg.scripts?.postinstall) {
      const r = spawnSync('npm', ['run', '-s', 'postinstall'], { cwd: tree, stdio: 'inherit', shell: process.platform === 'win32' });
      if (r.status !== 0) throw new Error('the base commit\'s postinstall failed');
    }
    // failing is what is wanted on the base, so neither exit code is used
    const onBase = { ...vitest(tree, tests, join(dir, 'base.json'), modules, limitMs, config), hung: /** @type {string[]} */ ([]), skipped: /** @type {string[]} */ ([]) };
    const onHead = vitest(resolve(repo), tests, join(dir, 'head.json'), modules, limitMs);
    if (onBase.timedOut && split) {
      if (tests.length === 1) onBase.hung = [...tests];
      else {
        // one file at a time: the hang is in the file that times out, the others are judged as usual
        const end = Date.now() + 2 * limitMs;
        const merged = { tests: new Map(), unloadable: [] };
        tests.forEach((f, i) => {
          const left = end - Date.now();
          if (left < 1000) { onBase.skipped.push(f); return; }
          const one = vitest(tree, [f], join(dir, `base-${i}.json`), modules, Math.min(limitMs, left), config);
          if (one.timedOut) { onBase.hung.push(f); return; }
          for (const [k, v] of one.result.tests) merged.tests.set(k, v);
          merged.unloadable.push(...one.result.unloadable);
        });
        onBase.result = merged;
      }
    }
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

/** A markdown table (one text, so the job's summary shows it as one) of what shows each fix. */
const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
const table = (rows) => ['| Fix | What it says | Shown by |', '|---|---|---|', ...rows.map((r) => `| ${r.n} | ${cell(r.text)} | ${cell(r.status === 'untested' ? `untested: ${r.reason}` : r.status === 'failed' ? `NOT SHOWN: ${r.reason}` : r.tests.join('<br>'))} |`)].join('\n');

export function main(argv = process.argv.slice(2), body = process.env.PR_BODY ?? '') {
  const [cmd, given, labelText = ''] = argv;
  // (origin/staging if left out: every pull request goes there)
  const base = given || 'origin/staging';
  if (!['plan', 'check'].includes(cmd)) {
    console.error('usage: node scripts/fix-tests.mjs plan|check [<base>, origin/staging if left out] [labels]   (the pull request\'s description in PR_BODY)');
    return 2;
  }
  const labels = labelText.split(',').map((s) => s.trim()).filter(Boolean);
  const from = forkPoint(base);
  const p = plan(changedFiles(from), (f) => show('HEAD', f), (f) => show(from, f), labels, body);
  const failed = p.errors.length > 0;
  if (cmd === 'plan') {
    report([...p.warnings.map((w) => `::warning::${w}`), ...p.errors.map((e) => `::error::${e}`), ...(failed ? [] : [p.level === 'warning' ? `::warning::${p.why}` : p.why]), ...p.details], { run: String(p.run && !failed) });
    return failed ? 1 : 0;
  }
  if (failed) { report([...p.errors.map((e) => `::error::${e}`), ...p.details]); return 1; }
  if (!p.run) { report([p.why, ...p.details]); return 0; }
  const perFixCheck = p.entries.length > 0;
  const { onBase, onHead } = runBoth(base, p.tests, p.copy, '.', { split: perFixCheck });
  if (onHead.timedOut) {
    report([`::error::The fix's tests took over ${RUN_LIMIT_MS / 60_000} minutes in the pull request itself: ${p.tests.join(', ')}.`]);
    return 1;
  }
  // with one fix and no section, a base run that hangs shows the bug, as before; with a section, only the files that hang do
  if (onBase.timedOut && !perFixCheck) {
    report([`The fix's tests ran over ${RUN_LIMIT_MS / 60_000} minutes on the code before it and pass in the pull request: the old code hangs, as the bug would.`]);
    return 0;
  }
  const shown = caught(onBase.result, onHead.result, onBase.hung);
  const notes = [
    ...(onBase.result.unloadable.length ? [
      'Could not load on the code before the fix (not counted: an import of something new says nothing about the bug):',
      ...onBase.result.unloadable.map((f) => `- ${f}`),
      'To make such a test count, move it into a test file that imports only what the code before the fix already has (an existing test file for that area), or name a test from one in "## Fix tests". npm run precheck runs this check before you push.',
    ] : []),
    ...(onBase.hung.length ? [`Ran over the time limit on the code before the fix, run one file at a time (counted as showing the bug: the old code hangs, as the bug would): ${onBase.hung.join(', ')}`] : []),
    ...(onBase.skipped.length ? [`Not run on the code before the fix (the time for it ran out), so not counted: ${onBase.skipped.join(', ')}`] : []),
  ];
  if (p.entries.length) {
    const r = perFix(p.fixes, p.entries, shown, [...onHead.result.tests.keys()], p.tests);
    const lines = [...r.warnings.map((w) => `::warning::${w}`), table(r.rows), ...notes];
    if (r.errors.length) {
      report([
        ...r.errors.map((e) => `::error::${e}`),
        'A fix needs a test that fails on the code before it and passes with it. Fix the line in "## Fix tests" (the test\'s full name, as Vitest writes it), add the test, or, if no test can show the bug, write "N. no failing test: <why>" for that fix.',
        ...lines,
      ]);
      return 1;
    }
    report([`Each fix is shown by a test that fails on the code before it and passes with it, or says why none can (${r.rows.length}):`, ...lines]);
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

if (isMain(import.meta.url)) process.exitCode = main();
