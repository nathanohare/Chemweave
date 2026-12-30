// The tally of what the Checks workflow stopped (scripts/check-catches.mjs).
import { describe, it, expect } from 'vitest';
// @ts-expect-error a plain JavaScript script
import { tally, toMarkdown, collect, makeApi } from '../scripts/check-catches.mjs';

const run = (id: number, pr: string, at: string, conclusion: string, failed: string[] = [], steps: string[] = ['build: smoke', 'tests: tests/x.test.ts']) => ({ id, pr, at, conclusion, failed, steps });

describe('check-catches tally', () => {
  it('counts a failure as caught when a later run on the same branch passes', () => {
    const t = tally([
      run(1, 'a', '2026-11-01T10:00:00Z', 'failure', ['build: smoke']),
      run(2, 'a', '2026-11-01T11:00:00Z', 'success'),
      run(3, 'b', '2026-11-02T10:00:00Z', 'failure', ['build: smoke']), // never fixed
    ]);
    const smoke = t.rows.find((r: { name: string }) => r.name === 'build: smoke');
    expect(smoke).toMatchObject({ failedRuns: 2, prs: 2, caught: 1, prLabels: ['a', 'b'] });
  });

  it('ignores cancelled runs and counts a check once per run', () => {
    const t = tally([
      run(1, 'a', '2026-11-01T10:00:00Z', 'cancelled', ['build: smoke']),
      run(2, 'a', '2026-11-01T11:00:00Z', 'failure', ['build: smoke', 'build: smoke']),
      run(3, 'a', '2026-11-01T12:00:00Z', 'success'),
    ]);
    expect(t.runs).toBe(2);
    expect(t.rows[0]).toMatchObject({ failedRuns: 1, caught: 1 });
  });

  it('counts a failure that a re-run cleared, ordering attempts of one run', () => {
    const t = tally([
      { ...run(5, 'a', '2026-11-01T10:00:00Z', 'success'), attempt: 2 },
      { ...run(5, 'a', '2026-11-01T10:00:00Z', 'failure', ['build: smoke']), attempt: 1 },
    ]);
    expect(t.rows[0]).toMatchObject({ name: 'build: smoke', failedRuns: 1, caught: 1 });
  });

  it('lists checks that never failed, counts test files, and orders by catches', () => {
    const t = tally([
      run(1, 'a', '2026-11-01T10:00:00Z', 'failure', ['tests: tests/a.test.ts'], ['build: smoke', 'tests: tests/a.test.ts', 'tests: tests/b.test.ts']),
      run(2, 'a', '2026-11-01T11:00:00Z', 'success', [], []),
    ]);
    expect(t.neverFired).toEqual(['build: smoke']);
    expect(t.neverFiredTestFiles).toBe(1);
    const md = toMarkdown(t, 30);
    expect(md).toContain('| tests: tests/a.test.ts | 1 | 1 | 1 | a |');
    expect(md).toContain('Never failed: build: smoke');
    expect(md).toContain('Test files that never failed: 1');
  });

  it('handles no runs, and breaks ties by id', () => {
    const t = tally([]);
    expect(t).toMatchObject({ runs: 0, prs: 0, neverFired: [] });
    expect(toMarkdown(t, 30)).toContain('No check failed.');
    // a check's name with a backslash or a bar keeps the table's columns (CodeQL #74)
    const odd = toMarkdown(tally([run(3, 'b', '2026-11-01T10:00:00Z', 'failure', ['lint: a\\|b'])]), 30);
    expect(odd).toContain('| lint: a\\\\\\|b | 1 |');
    const same = '2026-11-01T10:00:00Z';
    const tied = tally([run(2, 'a', same, 'success'), run(1, 'a', same, 'failure', ['build: smoke'])]);
    expect(tied.rows[0].caught).toBe(1);
  });
});

/** A fake GitHub API that answers by path prefix. */
function fakeApi(routes: Record<string, unknown>) {
  return async (path: string) => {
    for (const [prefix, body] of Object.entries(routes)) if (path.startsWith(prefix)) return typeof body === 'function' ? body(path) : body;
    throw new Error(`unexpected ${path}`);
  };
}

describe('check-catches collect', () => {
  const now = new Date('2026-11-29T12:00:00Z');
  const since = new Date('2026-11-25T12:00:00Z');
  const job = (conclusion: string, steps: { name: string; conclusion: string }[]) => ({ jobs: [{ id: 7, name: 'tests (1/2)', conclusion, steps }] });
  const mk = (id: number, conclusion: string, at: string, extra = {}) => ({ id, conclusion, run_started_at: at, created_at: at, head_branch: 'feat', head_repository: { full_name: 'o/r' }, head_sha: 'abc', run_attempt: 1, pull_requests: [], ...extra });

  it('keeps runs of merged pull requests, names failed test files, skips steps that did not run', async () => {
    const api = fakeApi({
      '/repos/o/r/actions/workflows/ci.yml/runs': { workflow_runs: [mk(1, 'failure', '2026-11-26T10:00:00Z'), mk(2, 'success', '2026-11-26T11:00:00Z'), mk(3, 'cancelled', '2026-11-26T12:00:00Z')] },
      '/repos/o/r/actions/runs/1/jobs': job('failure', [{ name: 'Run npx vitest run --shard=1/2', conclusion: 'failure' }, { name: 'Run speed', conclusion: 'skipped' }]),
      '/repos/o/r/actions/runs/2/jobs': job('success', [{ name: 'Run npx vitest run --shard=1/2', conclusion: 'success' }, { name: 'Run speed', conclusion: 'skipped' }]),
      '/repos/o/r/check-runs/7/annotations': [{ path: 'tests/ui-text-lint.test.ts' }, { path: 'src/x.ts' }],
      '/repos/o/r/commits/abc/pulls': [{ number: 123, head: { ref: 'feat' } }],
    });
    const { runs } = await collect(api, 'o/r', since, now, ['tests/ui-text-lint.test.ts', 'tests/other.test.ts']);
    const t = tally(runs);
    expect(t.rows).toEqual([expect.objectContaining({ name: 'tests: tests/ui-text-lint.test.ts', failedRuns: 1, caught: 1, prLabels: ['#123'] })]);
    expect(t.neverFired).toEqual([]); // the skipped step never ran; the vitest step is counted per file
    expect(t.runs).toBe(2); // the cancelled run is left out
  });

  it('leaves out the gate jobs that only repeat the test parts\' result, and names the growth check\'s files', async () => {
    const api = fakeApi({
      '/repos/o/r/actions/workflows/ci.yml/runs': { workflow_runs: [mk(1, 'failure', '2026-11-26T10:00:00Z')] },
      '/repos/o/r/actions/runs/1/jobs': { jobs: [
        { id: 7, name: 'tests (3/4)', conclusion: 'failure', steps: [{ name: 'Run npx vitest run --shard=3/4', conclusion: 'failure' }] },
        { id: 10, name: 'tests (1/2)', conclusion: 'failure', steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Gate: every part of the tests passed', conclusion: 'failure' }] },
        { id: 11, name: 'tests (2/2)', conclusion: 'failure', steps: [{ name: 'Gate: every part of the tests passed', conclusion: 'failure' }] },
        { id: 12, name: 'growth (2)', conclusion: 'failure', steps: [{ name: 'Run npx vitest run tests/growth- --shard=2/2', conclusion: 'failure' }] },
      ] },
      '/repos/o/r/check-runs/7/annotations': [{ path: 'tests/a.test.ts' }],
      '/repos/o/r/check-runs/12/annotations': [{ path: 'tests/growth-word.test.ts' }],
      '/repos/o/r/commits/': [],
    });
    const t = tally((await collect(api, 'o/r', since, now, ['tests/a.test.ts', 'tests/growth-word.test.ts'])).runs);
    expect(t.rows.map((r: { name: string }) => r.name)).toEqual(['tests: tests/a.test.ts', 'tests: tests/growth-word.test.ts']);
  });

  it('counts a failure from an earlier attempt and a job that failed outside any step', async () => {
    const api = fakeApi({
      '/repos/o/r/actions/workflows/ci.yml/runs': { workflow_runs: [mk(1, 'success', '2026-11-26T10:00:00Z', { run_attempt: 2 }), mk(2, 'failure', '2026-11-27T10:00:00Z', { head_branch: 'g' })] },
      '/repos/o/r/actions/runs/1/attempts/1/jobs': { jobs: [{ id: 8, name: 'build', conclusion: 'failure', steps: [{ name: 'Run npm run smoke', conclusion: 'failure' }] }] },
      '/repos/o/r/actions/runs/1/jobs': { jobs: [{ id: 8, name: 'build', conclusion: 'success', steps: [{ name: 'Run npm run smoke', conclusion: 'success' }] }] },
      '/repos/o/r/actions/runs/2/jobs': { jobs: [{ id: 9, name: 'build', conclusion: 'timed_out', steps: [{ name: 'Set up job', conclusion: 'success' }] }] },
      '/repos/o/r/commits/': [],
    });
    const t = tally((await collect(api, 'o/r', since, now)).runs);
    const names = t.rows.map((r: { name: string }) => r.name);
    expect(names).toContain('build: Run npm run smoke');
    expect(names.some((n: string) => n.startsWith('build: (a job failed outside any step'))).toBe(true);
    expect(t.rows.find((r: { name: string }) => r.name === 'build: Run npm run smoke')?.caught).toBe(1);
  });

  it('warns when a week has 1000 runs or more', async () => {
    const many = Array.from({ length: 100 }, (_, i) => mk(i + 1, 'cancelled', '2026-11-26T10:00:00Z'));
    const { notes } = await collect(fakeApi({ '/repos/o/r/actions/workflows/ci.yml/runs': { workflow_runs: many } }), 'o/r', since, now);
    expect(notes[0]).toContain('more than 1000 runs');
  });
});

describe('check-catches makeApi', () => {
  const res = (status: number, headers: Record<string, string> = {}, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body, text: async () => 'x', headers: { get: (k: string) => headers[k] ?? null } });
  it('waits when the rate limit asks, and gives up on a plain refusal', async () => {
    const waits: number[] = [];
    const seq = [res(403, { 'retry-after': '2' }), res(200, {}, { ok: true })];
    const api = makeApi('t', async () => seq.shift(), async (ms: number) => void waits.push(ms));
    expect(await api('/x')).toEqual({ ok: true });
    expect(waits).toEqual([2000]);
    const deny = makeApi('t', async () => res(403), async () => {});
    await expect(deny('/x')).rejects.toThrow('403');
  });
});
