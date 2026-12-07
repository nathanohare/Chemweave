// Apply an outside model's fix patch and check it before anything is pushed.
//   node scripts/apply-outside-patch.mjs <patch> [--expect <file,file,...>] [--applied]
//
// Outside fixers (GPT and Gemini models) write patches for their own verified findings, without
// running the tests. Their patches brought regressions and broken tests that the cross-check
// passed (#970, #978, #979, #993, #1035, #1039), and touched files beyond their findings (#1033 to
// #1036, #1043, #1045). This script:
//   1. applies the patch with `git apply --recount` (or, with --applied, takes it as already applied);
//   2. lists the files it touches, and with --expect (the files its findings name) fails when it
//      touches others, so a change beyond the findings is seen and either justified or dropped;
//   3. runs the whole test suite (which includes the hostile-input harness, the R3 round trips and
//      the one-way-in check), then npm run typecheck:strict.
// It never pushes or reverts: on a failure it says so and how to take the patch back out.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isMain } from './is-main.mjs';

/** The files a unified diff touches (its b/ side, or a/ for a deleted file). */
export function touchedFiles(patch) {
  const out = new Set();
  for (const line of patch.split(/\r?\n/)) {
    const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
    if (m) { out.add(m[2] === '/dev/null' ? m[1] : m[2]); continue; }
    const p = /^\+\+\+ b\/(.+)$/.exec(line);
    if (p) out.add(p[1].replace(/\t.*$/, ''));
  }
  return [...out].sort();
}

/**
 * The touched files outside what the findings name. Tests and change files that go with a fix are
 * always allowed (tests/ and changes/); an expected entry ending in / allows a whole folder.
 */
export function outsideScope(files, expected) {
  return files.filter((f) => !f.startsWith('tests/') && !f.startsWith('changes/') && !expected.some((e) => (e.endsWith('/') ? f.startsWith(e) : f === e)));
}

function run(cmd, args) {
  console.log(`\n$ ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
  return r.status === 0;
}

export function main(argv = process.argv.slice(2)) {
  const patch = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--expect');
  const ei = argv.indexOf('--expect');
  const expected = ei >= 0 ? (argv[ei + 1] ?? '').split(',').map((s) => s.trim()).filter(Boolean) : null;
  const applied = argv.includes('--applied');
  if (!patch) {
    console.error('usage: node scripts/apply-outside-patch.mjs <patch> [--expect <file,file,...>] [--applied]');
    return 2;
  }
  const text = readFileSync(patch, 'utf8');
  const files = touchedFiles(text);
  if (!files.length) { console.error(`${patch} touches no files: is it a unified diff?`); return 2; }
  if (!applied) {
    try { execFileSync('git', ['apply', '--recount', '--check', patch], { stdio: 'pipe' }); }
    catch (e) { console.error(`The patch doesn't apply:\n${String(e.stderr ?? e.message)}`); return 1; }
    execFileSync('git', ['apply', '--recount', patch], { stdio: 'inherit' });
    console.log(`Applied ${patch}.`);
  }
  console.log(`It touches ${files.length} file(s):\n${files.map((f) => `- ${f}`).join('\n')}`);
  const problems = [];
  if (expected) {
    const extra = outsideScope(files, expected);
    if (extra.length) problems.push(`it touches file(s) its findings don't name: ${extra.join(', ')} (keep a change there only with a reason in the pull request; otherwise take it out)`);
  } else console.log('(No --expect list: compare these files with the findings by hand.)');
  if (!run('npx', ['vitest', 'run'])) problems.push('the test suite fails');
  if (!run('npm', ['run', 'typecheck:strict'])) problems.push('npm run typecheck:strict fails');
  if (problems.length) {
    console.error(`\nThe patch is not ready:\n${problems.map((p) => `- ${p}`).join('\n')}\nTo take it back out: git apply -R --recount ${patch}`);
    return 1;
  }
  console.log('\nThe patch applies, stays within its findings, and the suite and the strict type check pass. Next: the rule 6 reviews.');
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
