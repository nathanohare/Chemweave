// Apply an outside model's fix patch and check it before anything is pushed.
//   node scripts/apply-outside-patch.mjs <patch> --expect <file,file,...> [--applied]
//
// Outside fixers (GPT and Gemini models) write patches for their own verified findings, without
// running the tests. Their patches brought regressions and broken tests that the cross-check
// passed (#970, #978, #979, #993, #1035, #1039), and touched files beyond their findings (#1033 to
// #1036, #1043, #1045). This script:
//   1. lists the files it touches (both names of a renamed file) and stops when it touches a file
//      its findings don't name (--expect), or deletes, renames or takes lines out of a test, so a
//      change beyond the findings, or a weaker check, is seen and either justified or dropped;
//   2. runs the tests of every file that imports a touched file, and the hostile-input harness for
//      the touched readers, before the patch and after it, and stops when a test that passed before
//      fails after, or a reader that read its samples now crashes, hangs or reads nothing: a fixer
//      that changed a shared helper for one caller broke the others (#1158, #1159, #1166);
//   3. applies the patch with `git apply --recount` (or, with --applied, takes it as already applied,
//      and skips step 2, which needs the tree without it);
//   4. runs the whole test suite (which includes the hostile-input harness, the R3 round trips and
//      the one-way-in check), then npm run typecheck:strict.
// It never pushes or reverts: on a failure it says so and how to take the patch back out.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from './is-main.mjs';

/** A path as git writes it in a patch: quoted C-style ("a/caf\303\251.ts") when it holds unusual characters. */
export function unquote(path) {
  if (!path.startsWith('"')) return path;
  const bytes = [];
  for (let i = 1; i < path.length - 1; i++) {
    const c = path[i];
    if (c !== '\\') { bytes.push(...Buffer.from(c, 'utf8')); continue; }
    const n = path[++i];
    if (/[0-7]/.test(n)) { bytes.push(parseInt(path.slice(i, i + 3), 8)); i += 2; }
    else bytes.push(({ n: 10, t: 9, r: 13, '"': 34, '\\': 92, a: 7, b: 8, f: 12, v: 11 })[n] ?? n.charCodeAt(0));
  }
  return Buffer.from(bytes).toString('utf8');
}

/** A diff --git line's two paths, each quoted or plain. */
const DIFF_GIT = /^diff --git ("(?:[^"\\]|\\.)*"|\S.*?) ("(?:[^"\\]|\\.)*"|\S.*?)$/;
const strip = (p, side) => { const u = unquote(p.replace(/\t.*$/, '')); return u.startsWith(`${side}/`) ? u.slice(2) : u; };

/**
 * What a unified diff does to each file: 'added', 'deleted', 'modified', or 'renamed' (listed under
 * both its old and its new name), and for each file whether the patch takes out any existing line.
 */
export function patchChanges(patch) {
  const files = new Map();
  let cur = null;
  const touch = (path, change) => {
    if (!path || path === '/dev/null') return;
    const f = files.get(path) ?? { path, change: 'modified', removesLines: false };
    if (change && (f.change === 'modified' || change === 'renamed')) f.change = change;
    files.set(path, f);
    return f;
  };
  const lines = patch.split(/\r?\n/);
  // a file's --- and +++ lines come as a pair just before its first @@; a line inside a hunk that
  // happens to start with --- or +++ (a removed "-- x", an added "++ y") never does
  const header = new Set();
  for (let i = 0; i + 2 < lines.length; i++) {
    if (lines[i].startsWith('--- ') && lines[i + 1].startsWith('+++ ') && lines[i + 2].startsWith('@@')) { header.add(i); header.add(i + 1); }
  }
  lines.forEach((line, i) => {
    let m;
    if ((m = DIFF_GIT.exec(line))) {
      const same = /^diff --git a\/(.+) b\/\1$/.exec(line);
      const a = same ? same[1] : strip(m[1], 'a'), b = same ? same[1] : strip(m[2], 'b');
      cur = { a, b, isNew: false };
      touch(a); touch(b);
    } else if (header.has(i) && line.startsWith('--- ')) {
      // a plain unified diff (no diff --git line) starts its file here
      const a = line.startsWith('--- /dev/null') ? null : strip(line.slice(4), 'a');
      const b = lines[i + 1].startsWith('+++ /dev/null') ? null : strip(lines[i + 1].slice(4), 'b');
      if (!cur || (cur.a !== a && cur.b !== b)) cur = { a: a ?? b, b: b ?? a, isNew: !a };
      if (!a) touch(b, 'added');
      else if (!b) touch(a, 'deleted');
      else { touch(a); touch(b); }
    } else if (header.has(i)) { /* the +++ half, read with its --- */ }
    else if (!cur) { /* text before the first file */ }
    else if (line.startsWith('new file mode')) { cur.isNew = true; touch(cur.b, 'added'); }
    else if (line.startsWith('deleted file mode')) touch(cur.a, 'deleted');
    else if ((m = /^rename (?:from|to) (.+)$/.exec(line))) touch(unquote(m[1]), 'renamed');
    else if ((m = /^copy to (.+)$/.exec(line))) touch(unquote(m[1]), 'added');
    else if (line.startsWith('-') && !cur.isNew) { const f = files.get(cur.a); if (f) f.removesLines = true; }
  });
  return [...files.values()].sort((x, y) => (x.path < y.path ? -1 : 1));
}

/** The files a unified diff touches, old and new names of a renamed file both included. */
export function touchedFiles(patch) {
  return patchChanges(patch).map((f) => f.path);
}

/**
 * What in the patch its findings don't cover. A file outside what the findings name is out of
 * scope (an expected entry ending in / allows a whole folder). Change files (changes/) and new
 * lines in tests (tests/) go with a fix and are allowed; but a test file the patch deletes, renames
 * or takes lines out of is listed too, because that is how a check gets weaker (an assertion
 * loosened, a known-problems list grown, a rule dropped).
 */
export function outsideScope(changes, expected) {
  const list = typeof changes[0] === 'string' ? changes.map((path) => ({ path, change: 'modified', removesLines: false })) : changes;
  const out = [];
  for (const f of list) {
    if (f.path.startsWith('changes/')) continue;
    if (f.path.startsWith('tests/')) {
      if (f.change === 'deleted' || f.change === 'renamed' || f.removesLines) out.push(`${f.path} (${f.change === 'modified' ? 'changes existing test lines' : f.change})`);
      continue;
    }
    if (!expected.some((e) => (e.endsWith('/') ? f.path.startsWith(e) : f.path === e))) out.push(f.path);
  }
  return out;
}

/** A source path without its extension, as an import names it: src/io/cml.ts -> src/io/cml. */
const stem = (p) => p.replace(/\.(m?[jt]sx?)$/, '');

/**
 * The test files that import a touched file (directly, by a relative path from tests/), given each
 * test file's text. A touched test file is its own caller.
 */
export function callerTests(touched, tests) {
  const wanted = new Set(touched.filter((p) => /^(src|scripts)\/.*\.(m?[jt]sx?)$/.test(p)).map(stem));
  const out = [];
  for (const [path, text] of Object.entries(tests)) {
    if (touched.includes(path)) { out.push(path); continue; }
    for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"]\.\.\/((?:src|scripts)\/[^'"]+)['"]/g)) {
      if (wanted.has(stem(m[1]))) { out.push(path); break; }
    }
  }
  return out.sort();
}

/** The hostile-input readers (file#function) that live in a touched file, from the harness's READERS list. */
export function touchedReaders(touched, harness) {
  const out = [];
  for (const m of harness.matchAll(/\{ entry: '([^']+)', fn: '(\w+)'/g)) if (touched.includes(m[1])) out.push({ entry: m[1], fn: m[2] });
  return out;
}

/** Each test's status from a vitest JSON report: "file > title" -> passed / failed / skipped. */
export function testStatuses(report) {
  const out = new Map();
  for (const f of report?.testResults ?? []) {
    const file = String(f.name ?? '').replace(/\\/g, '/').replace(/^.*?\/(tests\/)/, '$1');
    for (const a of f.assertionResults ?? []) out.set(`${file} > ${a.fullName ?? a.title}`, a.status);
    // a file that failed to load has no tests to compare: count it as one failed test
    if (!(f.assertionResults ?? []).length && f.status === 'failed') out.set(`${file} > (the file failed to load)`, 'failed');
  }
  return out;
}

/** Tests that passed before the patch and don't after (gone, or failing). */
export function brokenTests(before, after) {
  return [...before].filter(([k, s]) => s === 'passed' && after.get(k) !== 'passed').map(([k]) => `${k} (${after.get(k) ?? 'gone'})`);
}

const GOOD = /^(ok$|refused: )/;
/**
 * How the touched readers' outcomes changed, from the harness's HOSTILE_OUTCOMES lines. A variant
 * that was read or refused and now crashes, hangs or reads nothing is a problem; other changes are
 * listed to look at (a crash that became a refusal is a fix).
 */
export function outcomeChanges(beforeLines, afterLines) {
  const read = (text) => {
    const m = new Map();
    for (const line of text.split('\n').filter(Boolean)) {
      const { reader, outcomes } = JSON.parse(line);
      for (const o of outcomes) m.set(`${reader}, ${o.name}`, o.result);
    }
    return m;
  };
  const before = read(beforeLines), after = read(afterLines);
  const problems = [], changes = [];
  for (const [k, was] of before) {
    const now = after.get(k) ?? 'not run';
    if (now === was) continue;
    const line = `${k}: ${was} -> ${now}`;
    if (GOOD.test(was) && !GOOD.test(now)) problems.push(line);
    else changes.push(line);
  }
  return { problems, changes };
}

function listTests(dir = 'tests', out = {}) {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = `${dir}/${n}`;
    if (statSync(p).isDirectory()) listTests(p, out);
    else if (/\.test\.(m?[jt]sx?)$/.test(n)) out[p] = readFileSync(p, 'utf8');
  }
  return out;
}

const HARNESS = 'tests/hostile-input.test.ts';
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Runs the callers' tests and the touched readers' hostile checks once, and returns what they gave. */
function snapshot(dir, label, callers, readers) {
  const report = join(dir, `${label}.json`), outcomes = join(dir, `${label}-outcomes.jsonl`);
  let statuses = new Map();
  if (callers.length) {
    console.log(`\n$ npx vitest run ${callers.join(' ')} (${label} the patch)`);
    spawnSync('npx', ['vitest', 'run', ...callers, '--reporter=json', `--outputFile=${report}`], { stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
    try { statuses = testStatuses(JSON.parse(readFileSync(report, 'utf8'))); } catch { /* no report: every test counts as gone */ }
  }
  let lines = '';
  if (readers.length) {
    const pattern = readers.map((r) => `${escape(r.fn)}\\b.*\\(${escape(r.entry)}\\)`).join('|');
    console.log(`$ npx vitest run ${HARNESS} -t <the ${readers.length} touched reader(s)> (${label} the patch)`);
    spawnSync('npx', ['vitest', 'run', HARNESS, '-t', pattern], { stdio: 'ignore', env: { ...process.env, HOSTILE_OUTCOMES: outcomes }, shell: process.platform === 'win32' });
    lines = existsSync(outcomes) ? readFileSync(outcomes, 'utf8') : '';
  }
  return { statuses, lines };
}

function run(cmd, args) {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  return r.status === 0;
}

/** The command line: the patch, --expect a,b (or --expect=a,b), --any (no scope check), --applied. */
export function options(argv) {
  const o = { patch: null, expected: null, any: false, applied: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--expect') o.expected = argv[++i] ?? '';
    else if (a.startsWith('--expect=')) o.expected = a.slice(9);
    else if (a === '--any') o.any = true;
    else if (a === '--applied') o.applied = true;
    else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else o.patch = a;
  }
  if (o.expected !== null) o.expected = o.expected.split(',').map((s) => s.trim()).filter(Boolean);
  return o;
}

const USAGE = 'usage: node scripts/apply-outside-patch.mjs <patch> --expect <file,file,...> [--applied]\n       (or --any instead of --expect to skip the scope check, and say why in the pull request)';

export function main(argv = process.argv.slice(2)) {
  let o;
  try { o = options(argv); } catch (e) { console.error(`${e.message}\n${USAGE}`); return 2; }
  if (!o.patch || (!o.expected?.length && !o.any)) { console.error(USAGE); return 2; }
  const text = readFileSync(o.patch, 'utf8');
  const changes = patchChanges(text);
  if (!changes.length) { console.error(`${o.patch} touches no files: is it a unified diff?`); return 2; }
  console.log(`It touches ${changes.length} file(s):\n${changes.map((f) => `- ${f.path} (${f.change})`).join('\n')}`);
  if (!o.any) {
    const extra = outsideScope(changes, o.expected);
    if (extra.length) {
      console.error(`\nThe patch goes beyond its findings: ${extra.join(', ')}.\nTake those parts out, or keep them with a reason in the pull request and run again with them in --expect (or --any).`);
      return 1;
    }
  }
  const problems = [];
  if (!o.applied) {
    try { execFileSync('git', ['apply', '--recount', '--check', o.patch], { stdio: 'pipe' }); }
    catch (e) { console.error(`The patch doesn't apply:\n${String(e.stderr ?? e.message)}`); return 1; }
    const touched = changes.map((f) => f.path);
    const callers = callerTests(touched, listTests());
    const readers = existsSync(HARNESS) ? touchedReaders(touched, readFileSync(HARNESS, 'utf8')) : [];
    const dir = mkdtempSync(join(tmpdir(), 'outside-patch-'));
    console.log(`\nBefore and after: ${callers.length} test file(s) that use the touched files, ${readers.length} touched reader(s).`);
    const before = snapshot(dir, 'before', callers, readers);
    execFileSync('git', ['apply', '--recount', o.patch], { stdio: 'inherit' });
    console.log(`Applied ${o.patch}.`);
    const after = snapshot(dir, 'after', callers, readers);
    rmSync(dir, { recursive: true, force: true });
    const broke = brokenTests(before.statuses, after.statuses);
    if (broke.length) problems.push(`tests that passed before the patch fail after it:\n  ${broke.join('\n  ')}`);
    const { problems: worse, changes: other } = outcomeChanges(before.lines, after.lines);
    if (worse.length) problems.push(`readers that read or refused a sample now don't:\n  ${worse.join('\n  ')}`);
    if (other.length) console.log(`\nReader outcomes the patch changed (look at each):\n  ${other.join('\n  ')}`);
    if (problems.length) {
      console.error(`\nThe patch is not ready:\n${problems.map((p) => `- ${p}`).join('\n')}\nTo take it back out: git apply -R --recount ${o.patch}`);
      return 1;
    }
  } else console.log('\n(--applied: no before-and-after comparison, which needs the tree without the patch.)');
  if (!run('npx', ['vitest', 'run'])) problems.push('the test suite fails');
  if (!run('npm', ['run', 'typecheck:strict'])) problems.push('npm run typecheck:strict fails');
  if (problems.length) {
    console.error(`\nThe patch is not ready:\n${problems.map((p) => `- ${p}`).join('\n')}\nTo take it back out: git apply -R --recount ${o.patch}`);
    return 1;
  }
  console.log('\nThe patch applies, stays within its findings, and the suite and the strict type check pass. Next: the rule 6 reviews.');
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
