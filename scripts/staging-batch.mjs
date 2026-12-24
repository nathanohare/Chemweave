// Which merges into staging the slow checks have not seen yet (.github/workflows/staging-checks.yml).
//   node scripts/staging-batch.mjs plan <push|schedule|workflow_dispatch|pull_request> [<last checked commit>]
//   node scripts/staging-batch.mjs report <base> <head> <job=result>...
//
// plan: prints base=, tip= (the batch's last commit) and run= for GITHUB_OUTPUT. A push to staging runs the checks once BATCH
// merges have landed since the last commit they checked; the nightly run and a run by hand take
// whatever is left; a pull request that changes the workflow tries it on itself. A merge is counted
// along staging's own line of commits (--first-parent), so a merge commit that brings in many counts
// once, as a squash merge does. With no last commit, or one staging no longer holds (staging was made
// anew from main), the batch starts where staging left main.
// report: the failed checks and the merges they covered, as Markdown.
import { execFileSync } from 'node:child_process';
import { isMain } from './is-main.mjs';

/** How many merges into staging make a batch (maintainer, 2026-12-23). */
export const BATCH = 15;

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The batch to check now: its first commit (not in it), its last one, how many merges, and whether to run. */
export function plan(event, last, { cwd = process.cwd(), main = 'origin/main' } = {}) {
  const head = git(cwd, 'rev-parse', 'HEAD');
  if (event === 'pull_request') return { base: git(cwd, 'rev-parse', 'HEAD^1'), head, count: 1, run: true };
  let base = '';
  if (/^[0-9a-f]{40}$/.test(last ?? '')) {
    try { git(cwd, 'merge-base', '--is-ancestor', last, head); base = last; } catch { /* staging was made anew */ }
  }
  if (!base) base = git(cwd, 'merge-base', main, head);
  const count = Number(git(cwd, 'rev-list', '--count', '--first-parent', `${base}..${head}`));
  return { base, head, count, run: count >= (event === 'push' ? BATCH : 1) };
}

/** The most merges a report lists (GitHub refuses an issue over 65,536 characters). */
const MOST_LISTED = 200;

/** What failed and the merges it covered, as Markdown. */
export function report(base, head, results, { cwd = process.cwd() } = {}) {
  const failed = results.map((r) => r.split('=')).filter(([, result]) => result !== 'success').map(([job, result]) => `- ${job} (${result === 'cancelled' ? 'ran out of time' : result})`);
  const all = git(cwd, 'log', '--first-parent', '--format=%h %<(200,trunc)%s', `${base}..${head}`).split('\n').map((l) => l.trimEnd()).filter(Boolean);
  const merges = all.slice(0, MOST_LISTED).join('\n') + (all.length > MOST_LISTED ? `\n... and ${all.length - MOST_LISTED} earlier ones` : '');
  // the titles go in a code block, longer than any run of backquotes in them, so nothing in one is a link, a mention or markup
  const fence = '`'.repeat(Math.max(3, ...(merges.match(/`+/g) ?? []).map((s) => s.length + 1)));
  return ['These checks failed on staging:', '', ...failed, '',
    `The cause is in one of the ${all.length} merges from ${base.slice(0, 8)} (checked before) to ${head.slice(0, 8)}, newest first, unless the check already failed on an earlier batch and that isn't fixed yet:`, '',
    fence, merges, fence, '',
    'How to run each check on a commit in between: docs/developers.md, Checks for the standing rules.', ''].join('\n');
}

if (isMain(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'plan') {
    const p = plan(args[0], args[1]);
    console.log(`base=${p.base}\ntip=${p.head}\nrun=${p.run}`);
    console.error(`${p.count} merge(s) since ${p.base.slice(0, 8)}: ${p.run ? 'checking them now' : `waiting for ${BATCH}, or for the nightly run`}.`);
  } else if (command === 'report' && args.length >= 3) process.stdout.write(report(args[0], args[1], args.slice(2)));
  else { console.error('Usage: staging-batch.mjs plan <event> [<last commit>] | report <base> <head> <job=result>...'); process.exit(2); }
}
