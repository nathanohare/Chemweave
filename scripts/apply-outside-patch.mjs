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
//   2. applies the patch with `git apply --recount` (or, with --applied, takes it as already applied);
//   3. runs the whole test suite (which includes the hostile-input harness, the R3 round trips and
//      the one-way-in check), then npm run typecheck:strict.
// It never pushes or reverts: on a failure it says so and how to take the patch back out.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
  if (!o.applied) {
    try { execFileSync('git', ['apply', '--recount', '--check', o.patch], { stdio: 'pipe' }); }
    catch (e) { console.error(`The patch doesn't apply:\n${String(e.stderr ?? e.message)}`); return 1; }
    execFileSync('git', ['apply', '--recount', o.patch], { stdio: 'inherit' });
    console.log(`Applied ${o.patch}.`);
  }
  const problems = [];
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
