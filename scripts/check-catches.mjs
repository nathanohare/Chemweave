// Counts what the Checks workflow (.github/workflows/ci.yml) stopped before a merge.
//   node scripts/check-catches.mjs [--days 30] [--json file]
// Needs GITHUB_TOKEN (read access to Actions and checks) and GITHUB_REPOSITORY; the weekly
// .github/workflows/check-catches.yml runs it and writes the tally to its job summary.
//
// A check "fires" when one of its steps (or, for the unit tests, one of the test files the
// run's annotations name) fails in a pull request's Checks run, in any attempt (a re-run that
// passed still counts the first failure). It "caught" something when a later Checks run on the
// same branch passed: the author fixed what it found. Runs that were cancelled (a newer push
// replaced them) are ignored, and a failure caused by a flaky runner is counted too, so read the
// numbers as "about how often", and look at a check's pull requests before judging it.
// Runs are told apart by branch, because GitHub empties a run's pull request list once the pull
// request is merged. The unit tests count as one check per test file; the test files that never
// failed are only counted (there are hundreds).
//
// Only Node's own modules, so it also runs in a job that skips `npm ci`.
import { writeFileSync, realpathSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * @typedef {{ id: number, attempt?: number, pr: string, label?: string, at: string, conclusion: string, failed: string[], steps: string[] }} RunInfo
 * pr: what the run belongs to (its branch); label: how to show it (#number); attempt: which try
 * of the run this is; failed: names of the checks that failed; steps: every check the run ran.
 */

/**
 * The tally, per check: how many runs it failed in, in how many branches, and in how many of
 * those a later run passed.
 * @param {RunInfo[]} runs
 */
export function tally(runs) {
  const byPr = new Map();
  for (const r of runs) {
    if (r.conclusion !== 'success' && r.conclusion !== 'failure') continue;
    if (!byPr.has(r.pr)) byPr.set(r.pr, []);
    byPr.get(r.pr).push(r);
  }
  /** @type {Map<string, { failedRuns: number, prs: Set<string>, caught: Set<string> }>} */
  const checks = new Map();
  const labels = new Map();
  const seen = new Set();
  for (const [pr, list] of byPr) {
    list.sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id || (a.attempt ?? 0) - (b.attempt ?? 0));
    list.forEach((run, i) => {
      labels.set(pr, run.label ?? labels.get(pr) ?? pr);
      for (const s of run.steps) seen.add(s);
      const fixedLater = list.slice(i + 1).some((x) => x.conclusion === 'success');
      for (const name of new Set(run.failed)) {
        let c = checks.get(name);
        if (!c) checks.set(name, (c = { failedRuns: 0, prs: new Set(), caught: new Set() }));
        c.failedRuns++;
        c.prs.add(pr);
        if (fixedLater) c.caught.add(pr);
      }
    });
  }
  const rows = [...checks]
    .map(([name, c]) => ({ name, failedRuns: c.failedRuns, prs: c.prs.size, caught: c.caught.size, prLabels: [...c.prs].map((p) => labels.get(p)).sort() }))
    .sort((a, b) => b.caught - a.caught || b.failedRuns - a.failedRuns || a.name.localeCompare(b.name));
  const never = [...seen].filter((s) => !checks.has(s)).sort();
  const neverTests = never.filter((s) => s.startsWith('tests: tests/'));
  return {
    runs: runs.filter((r) => r.conclusion === 'success' || r.conclusion === 'failure').length,
    prs: byPr.size,
    rows,
    neverFired: never.filter((s) => !s.startsWith('tests: tests/')),
    neverFiredTestFiles: neverTests.length,
  };
}

/** The tally as a Markdown table. */
export function toMarkdown(t, days, notes = []) {
  const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
  const lines = [`## What the checks stopped (last ${days} days)`, '', `${t.runs} finished Checks runs on ${t.prs} branches.`, ''];
  for (const n of notes) lines.push(`Note: ${n}`, '');
  if (!t.rows.length) lines.push('No check failed.');
  else {
    lines.push('| Check | Failed runs | Branches | Passed on a later run | Pull requests |', '|---|---|---|---|---|');
    for (const r of t.rows) lines.push(`| ${cell(r.name)} | ${r.failedRuns} | ${r.prs} | ${r.caught} | ${r.prLabels.join(', ')} |`);
  }
  lines.push('', `Never failed: ${t.neverFired.length ? t.neverFired.map(cell).join('; ') : 'none'}`);
  lines.push('', `Test files that never failed: ${t.neverFiredTestFiles}`);
  return lines.join('\n') + '\n';
}

const TEST_FILE = /^tests\/.+\.test\.\w+$/;
const SKIP_STEP = /^(Set up job|Complete job|Post |Run actions\/)/;
const GATE_STEP = /^Gate: /;
const UNATTRIBUTED = '(a job failed outside any step: timeout or runner)';

/** A GitHub API call as JSON, trying again after a server error or when the rate limit asks for a pause. */
export function makeApi(token, doFetch = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
  return async function api(path) {
    let last;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await doFetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
        if (res.ok) return res.json();
        last = new Error(`${path}: ${res.status} ${await res.text()}`);
        const retryAfter = Number(res.headers?.get?.('retry-after'));
        const reset = Number(res.headers?.get?.('x-ratelimit-reset'));
        const paused = res.status === 403 || res.status === 429;
        if (paused && res.headers?.get?.('x-ratelimit-remaining') !== '0' && !retryAfter) break; // a real refusal
        if (!paused && res.status < 500) break;
        const wait = retryAfter ? retryAfter * 1000 : reset ? Math.max(0, reset * 1000 - Date.now()) + 1000 : 5000 * 3 ** attempt;
        if (wait > 120000) break; // the limit resets later than this job should wait
        await sleep(wait);
      } catch (e) {
        last = e;
        await sleep(5000 * 3 ** attempt);
      }
    }
    throw last;
  };
}

/** The checks that failed, and every check that ran, in one attempt's jobs. */
async function readJobs(api, repo, jobs) {
  const failed = [];
  const steps = [];
  for (const job of jobs) {
    // a gate job only repeats other jobs' result (the required "tests (1/2)" and "tests (2/2)" pass
    // when every part of the tests passed), so it would count the same failure twice
    if ((job.steps ?? []).some((s) => GATE_STEP.test(s.name))) continue;
    const jobName = job.name.replace(/ \(\d+(\/\d+)?\)$/, '');
    const jobFailed = job.conclusion === 'failure' || job.conclusion === 'timed_out';
    let sawFailure = false;
    for (const s of job.steps ?? []) {
      if (SKIP_STEP.test(s.name)) continue;
      // the shard number stays out of a name, so all parts of the unit tests are one check
      const name = `${jobName}: ${s.name.replace(/ --shard=\d+\/\d+/, '')}`;
      const isTests = /^(tests|growth)\b/.test(jobName) && /vitest run/.test(s.name);
      if (s.conclusion === 'skipped' || s.conclusion == null) continue; // it never ran
      const bad = s.conclusion === 'failure' || ((s.conclusion === 'cancelled' || s.conclusion === 'timed_out') && jobFailed);
      if (!isTests) steps.push(name);
      if (!bad) continue;
      sawFailure = true;
      let files = [];
      if (isTests) {
        try {
          // GitHub keeps only about ten annotations per step, so a run with more failing files lists some of them
          const notes = await api(`/repos/${repo}/check-runs/${job.id}/annotations?per_page=100`);
          files = [...new Set(notes.map((n) => n.path).filter((p) => TEST_FILE.test(p)))];
        } catch { /* fall back to the step name */ }
      }
      if (files.length) for (const f of files) failed.push(`tests: ${f}`);
      else failed.push(s.conclusion === 'failure' ? name : `${name} (${s.conclusion})`);
    }
    if (jobFailed && !sawFailure) failed.push(`${jobName}: ${UNATTRIBUTED}`);
  }
  return { failed, steps };
}

/** `fn` of each item, five at a time, the answers in the items' order. */
async function fiveAtATime(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/**
 * Every finished Checks run on a pull request from `since` to now, as RunInfo (earlier attempts
 * of a re-run included). Jobs are read only for runs that failed in some attempt, plus the most
 * recent passing run, to keep to the token's request limit.
 */
export async function collect(api, repo, since, now = new Date(), testFiles = []) {
  const notes = [];
  const runs = new Map();
  // a week at a time: the runs list stops at 1000 results
  for (let end = now.getTime(); end > since.getTime(); end -= 7 * 864e5) {
    const start = Math.max(since.getTime(), end - 7 * 864e5);
    const range = `${new Date(start).toISOString().slice(0, 19)}Z..${new Date(end).toISOString().slice(0, 19)}Z`;
    let got = 0;
    for (let page = 1; page <= 10; page++) {
      const body = await api(`/repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&per_page=100&page=${page}&created=${range}`);
      for (const run of body.workflow_runs) runs.set(run.id, run);
      got += body.workflow_runs.length;
      if (body.workflow_runs.length < 100) break;
    }
    if (got >= 1000) notes.push(`more than 1000 runs between ${range}: the oldest are missing`);
  }
  const labelOf = new Map();
  const byRecent = [...runs.values()].sort((a, b) => b.run_started_at.localeCompare(a.run_started_at));
  const lastPass = byRecent.find((r) => r.conclusion === 'success');
  // (about a thousand requests for a month of runs: one after another they took 15 min on 2026-12-30)
  const out = (await fiveAtATime(byRecent, async (run) => {
    const out = [];
    const pr = `${run.head_repository?.full_name ?? ''}:${run.head_branch}`;
    const attempt = run.run_attempt ?? 1;
    const at = run.run_started_at ?? run.created_at;
    const wasRerun = attempt > 1;
    const needJobs = run.conclusion === 'failure' || wasRerun || run === lastPass;
    if (run.conclusion !== 'success' && run.conclusion !== 'failure' && !wasRerun) return out;
    if (!needJobs) {
      out.push({ id: run.id, attempt, pr, at, conclusion: run.conclusion, failed: [], steps: [] });
      return out;
    }
    // earlier attempts first: a flaky failure that a re-run cleared still counts
    for (let n = 1; n < attempt; n++) {
      const jobs = (await api(`/repos/${repo}/actions/runs/${run.id}/attempts/${n}/jobs?per_page=100`)).jobs;
      const r = await readJobs(api, repo, jobs);
      if (r.failed.length) out.push({ id: run.id, attempt: n, pr, at, conclusion: 'failure', failed: r.failed, steps: r.steps });
    }
    if (run.conclusion === 'cancelled') return out;
    const jobs = (await api(`/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`)).jobs;
    const r = await readJobs(api, repo, jobs);
    out.push({ id: run.id, attempt, pr, at, conclusion: run.conclusion, failed: r.failed, steps: r.steps });
    return out;
  })).flat();
  // (a branch's newest failed run, as byRecent has them)
  for (const r of out) if (r.failed.length && r.attempt === (runs.get(r.id).run_attempt ?? 1) && !labelOf.has(r.pr)) labelOf.set(r.pr, runs.get(r.id).head_sha);
  // show a failed branch as its pull request number
  await fiveAtATime([...labelOf], async ([pr, sha]) => {
    let label = pr.split(':').slice(1).join(':');
    try {
      const pulls = await api(`/repos/${repo}/commits/${sha}/pulls?per_page=10`);
      const mine = pulls.find((p) => p.head?.ref === label) ?? pulls[0];
      if (mine) label = `#${mine.number}`;
    } catch { /* keep the branch name */ }
    for (const r of out) if (r.pr === pr) r.label = label;
  });
  // every test file counts as a check that ran, so the ones that never fail can be counted
  for (const r of out) if (r.steps.length) for (const f of testFiles) r.steps.push(`tests: ${f}`);
  return { runs: out, notes };
}

async function main(argv) {
  let days = 30;
  let json = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--days') days = Number(argv[++i]);
    else if (argv[i] === '--json') json = argv[++i];
    else throw new Error(`unknown option "${argv[i]}"`);
  }
  if (!Number.isFinite(days) || days <= 0) throw new Error('--days takes a number of days');
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) throw new Error('set GITHUB_TOKEN and GITHUB_REPOSITORY');
  const testFiles = readdirSync('tests').filter((f) => /\.test\.\w+$/.test(f)).map((f) => `tests/${f}`);
  const now = new Date();
  const { runs, notes } = await collect(makeApi(token), repo, new Date(now.getTime() - days * 864e5), now, testFiles);
  const t = tally(runs);
  if (json) writeFileSync(json, JSON.stringify(t, null, 2));
  process.stdout.write(toMarkdown(t, days, notes));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
