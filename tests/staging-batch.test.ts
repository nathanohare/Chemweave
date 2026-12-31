// The slow checks on staging in batches (.github/workflows/staging-checks.yml): which merges make a
// batch (scripts/staging-batch.mjs, on a repository made here), what a failure says, and that the
// jobs still run the commands ci.yml runs on the pull request into main.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error a plain JavaScript script
import { BATCH, plan, report } from '../scripts/staging-batch.mjs';

let cwd = '';
const git = (...args: string[]) => execFileSync('git', args, {
  cwd, encoding: 'utf8',
  env: { ...process.env, GIT_AUTHOR_NAME: 'Researcher', GIT_AUTHOR_EMAIL: 'r@example.com', GIT_COMMITTER_NAME: 'Researcher', GIT_COMMITTER_EMAIL: 'r@example.com' },
}).trim();
const commit = (title: string) => { git('commit', '-q', '--allow-empty', '-m', title); return git('rev-parse', 'HEAD'); };
const at = (event: string, last?: string) => plan(event, last, { cwd, main: 'main' });

describe('which merges make a batch', () => {
  let left = '', first = '';
  beforeAll(() => {
    cwd = mkdtempSync(join(tmpdir(), 'staging-batch-'));
    git('init', '-q', '-b', 'main');
    left = commit('release');
    git('checkout', '-q', '-b', 'staging');
    first = commit('merge 1');
    for (let i = 2; i < BATCH; i++) commit(`merge ${i}`);
  });
  afterAll(() => rmSync(cwd, { recursive: true, force: true }));

  it('waits on a push until 15 merges have landed, and takes what is left at night or by hand', () => {
    expect(BATCH).toBe(15);
    expect(at('push')).toMatchObject({ base: left, count: 14, run: false });
    expect(at('schedule')).toMatchObject({ base: left, count: 14, run: true });
    expect(at('workflow_dispatch')).toMatchObject({ count: 14, run: true });
    // a merge commit that brings in three commits is one merge
    git('checkout', '-q', '-b', 'feature');
    for (let i = 0; i < 3; i++) commit(`part ${i}`);
    git('checkout', '-q', 'staging');
    git('merge', '-q', '--no-ff', '-m', 'merge 15', 'feature');
    expect(at('push')).toMatchObject({ base: left, count: 15, run: true });
  });

  it('counts from the last commit checked, and runs nothing when there is nothing new', () => {
    expect(at('push', first)).toMatchObject({ base: first, count: 14, run: false });
    const head = git('rev-parse', 'HEAD');
    for (const e of ['push', 'schedule', 'workflow_dispatch']) expect(at(e, head), e).toMatchObject({ base: head, head, count: 0, run: false });
  });

  it('starts where staging left main when the last commit is unknown, garbled or no longer on staging', () => {
    git('checkout', '-q', '-b', 'old', left);
    const gone = commit('on a staging since deleted');
    git('checkout', '-q', 'staging');
    for (const last of [undefined, '', gone, '0'.repeat(40), '--all', 'HEAD', `${first}\n--all`]) expect(at('push', last).base, String(last)).toBe(left);
  });

  it('tries the workflow on a pull request that changes it', () => {
    expect(at('pull_request')).toEqual({ base: git('rev-parse', 'HEAD^1'), head: git('rev-parse', 'HEAD'), count: 1, run: true });
  });

  it('names the failed checks and the merges covered, with no mention or markup from a title', () => {
    const base = git('rev-parse', 'HEAD');
    commit('Fix ```x``` for @someone');
    commit('Second');
    const head = git('rev-parse', 'HEAD');
    const text = report(base, head, ['speed=failure', 'essentials=success', 'KWin window check=cancelled'], { cwd });
    expect(text).toContain('- speed (failure)\n- KWin window check (ran out of time)');
    expect(text).not.toContain('essentials');
    expect(text).toContain(`one of the 2 merges from ${base.slice(0, 8)} (checked before) to ${head.slice(0, 8)}`);
    // a range too long for an issue is cut
    const many = git('commit-tree', '-m', 'x', 'HEAD^{tree}');
    let tip = many;
    for (let i = 0; i < 203; i++) tip = git('commit-tree', '-p', tip, '-m', 'y'.repeat(900), 'HEAD^{tree}');
    const long = report(many, tip, ['speed=failure'], { cwd });
    expect(long).toContain('the 203 merges');
    expect(long).toContain('... and 3 earlier ones');
    expect(long.length).toBeLessThan(60_000);
    expect(text).toMatch(/\n````\n\w+ Second\n\w+ Fix ```x``` for @someone\n````\n/);
  });
});

describe('the workflow', () => {
  const text = (f: string) => readFileSync(join('.github/workflows', f), 'utf8');
  /** One job of a workflow, without comment lines. */
  const job = (f: string, id: string) => `${text(f)}\n`.split(`\n  ${id}:\n`)[1].split(/\n {2}[a-z][\w-]*:\n/)[0].split('\n').filter((l) => !/^\s*#/.test(l));
  /** The commands of a job's run: steps, without the start-up label's lines (it is a pull request's). */
  const commands = (f: string, id: string) => job(f, id).map((l) => l.trim().replace(/^- /, '').replace(/^run: (?!\|)/, ''))
    .filter((l) => /^\(?(cd|cp|for|npx|npm|node|done)\b/.test(l));

  it('runs the same commands as the checks on the pull request into main', () => {
    for (const id of ['speed', 'speed-startup', 'essentials', 'growth']) {
      expect(commands('ci.yml', id).length, id).toBeGreaterThan(id === 'growth' ? 1 : 3);
      expect(commands('staging-checks.yml', id), id).toEqual(commands('ci.yml', id));
    }
    expect(job('staging-checks.yml', 'kwin').join('\n')).toContain('uses: ./.github/workflows/linux-desktop.yml');
  });

  it('compares the last commit of the batch with the commit before its first', () => {
    for (const id of ['speed', 'speed-startup']) {
      const j = job('staging-checks.yml', id).join('\n');
      expect(j).toContain('path: head\n          ref: ${{ needs.batch.outputs.tip }}');
      expect(j).toContain('path: base\n          ref: ${{ needs.batch.outputs.base }}');
    }
  });

  it('records a batch once every check has finished, never from a pull request or a run stopped by hand', () => {
    const j = job('staging-checks.yml', 'finish').join('\n');
    expect(j).toContain('needs: [batch, speed, speed-startup, essentials, growth, kwin]');
    // (a job over its time limit is "cancelled": reported like a failure, not left out)
    expect(j).toContain("\n    if: github.event_name != 'pull_request' && !cancelled() && needs.batch.outputs.run == 'true'\n".trimStart());
    expect(j.match(/if: contains\(needs\.\*\.result, 'failure'\) \|\| contains\(needs\.\*\.result, 'cancelled'\)/g)).toHaveLength(2);
    // recorded only once a failure has its issue
    expect(j.indexOf('name: staging-checked')).toBeGreaterThan(j.indexOf('staging-batch.mjs report'));
    // staging itself, whose newest commit may be past the one the run started from
    expect(text('staging-checks.yml')).toContain("ref: ${{ github.event_name == 'pull_request' && github.sha || 'staging' }}");
  });

  it('never runs staging\'s code in a run on main, whose cache every branch reads', () => {
    // every other job waits for batch, and runs only when batch ran and said so (or not at all)
    const batch = job('staging-checks.yml', 'batch').join('\n');
    expect(batch).toContain("&& (github.event_name == 'pull_request' || github.ref == 'refs/heads/staging') }}");
    for (const id of ['speed', 'speed-startup', 'essentials', 'growth', 'kwin', 'finish']) {
      const j = job('staging-checks.yml', id).join('\n');
      expect(j, id).toMatch(/\n? {4}needs: (batch|\[batch, .*\])\n/);
      expect(j, id).toMatch(/ {4}if: .*needs\.batch\.outputs\.run == 'true'\n/);
    }
    // the night's run, and one by hand on main, only start one on staging, and check nothing out
    const nightly = job('staging-checks.yml', 'nightly').join('\n');
    expect(nightly).toContain("if: github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')");
    expect(nightly).toMatch(/dispatches" -f ref=staging$/m);
    expect(nightly).not.toContain('uses:');
    const ids = [...text('staging-checks.yml').split('\njobs:\n')[1].matchAll(/^ {2}([a-z][\w-]*):$/gm)].map((m) => m[1]);
    expect(ids).toEqual(['nightly', 'batch', 'speed', 'speed-startup', 'essentials', 'growth', 'kwin', 'finish']);
  });

  it('prints the last commit under the name the jobs read', () => {
    expect(readFileSync('scripts/staging-batch.mjs', 'utf8')).toContain('console.log(`base=${p.base}\\ntip=${p.head}\\nrun=${p.run}`)');
    expect(text('staging-checks.yml')).toContain('tip: ${{ steps.plan.outputs.tip }}');
  });

  it('gives no job the name of a check a pull request into main has', () => {
    const names = (f: string) => [...text(f).matchAll(/^ {4}name: (.*)$/gm)].map((m) => m[1]);
    for (const n of names('staging-checks.yml')) expect(n).toMatch(/\bbatch\b/);
    expect(names('linux-desktop.yml')[0]).toContain("inputs.tip && 'KWin window check (staging batch)'");
  });
});
