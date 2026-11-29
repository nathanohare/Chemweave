// Counts what the Checks workflow (.github/workflows/ci.yml) stopped before a merge.
//   node scripts/check-catches.mjs [--days 30] [--json file]
// Needs GITHUB_TOKEN (read access to Actions and checks) and GITHUB_REPOSITORY; the weekly
// .github/workflows/check-catches.yml runs it and writes the tally to its job summary.
//
// A check "fires" when one of its steps (or, for the unit tests, one of the test files the
// run's annotations name) fails in a pull request's Checks run. It "caught" something when a
// later Checks run on the same pull request passed: the author fixed what it found before
// merging. Runs that were cancelled (a newer push replaced them) are ignored. A check that
// works leaves no other trace, and a failure caused by a flaky runner is counted too, so read
// the numbers as "about how often", and look at a check's pull requests before judging it.
//
// Only Node's own modules, so it also runs in a job that skips `npm ci`.
import { writeFileSync } from 'node:fs';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * @typedef {{ id: number, pr: number, at: string, conclusion: string, failed: string[], steps: string[] }} RunInfo
 * pr: the pull request's number; failed: names of the checks that failed in the run; steps: every
 * check the run ran (for finding the ones that never fire).
 */

/**
 * The tally, per check: how many runs it failed in, in how many pull requests, and in how many of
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
  /** @type {Map<string, { failedRuns: number, prs: Set<number>, caught: Set<number> }>} */
  const checks = new Map();
  const seen = new Set();
  for (const [pr, list] of byPr) {
    list.sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
    list.forEach((run, i) => {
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
    .map(([name, c]) => ({ name, failedRuns: c.failedRuns, prs: c.prs.size, caught: c.caught.size, prNumbers: [...c.prs].sort((a, b) => a - b) }))
    .sort((a, b) => b.caught - a.caught || b.failedRuns - a.failedRuns || a.name.localeCompare(b.name));
  const neverFired = [...seen].filter((s) => !checks.has(s)).sort();
  return { runs: runs.filter((r) => r.conclusion === 'success' || r.conclusion === 'failure').length, prs: byPr.size, rows, neverFired };
}

/** The tally as a Markdown table. */
export function toMarkdown(t, days) {
  const lines = [`## What the checks stopped (last ${days} days)`, '', `${t.runs} finished Checks runs on ${t.prs} pull requests.`, ''];
  if (!t.rows.length) lines.push('No check failed.');
  else {
    lines.push('| Check | Failed runs | Pull requests | Fixed before merge | Pull requests (numbers) |', '|---|---|---|---|---|');
    for (const r of t.rows) lines.push(`| ${r.name} | ${r.failedRuns} | ${r.prs} | ${r.caught} | ${r.prNumbers.map((n) => '#' + n).join(', ')} |`);
  }
  lines.push('', `Never failed: ${t.neverFired.length ? t.neverFired.join('; ') : 'none'}`);
  return lines.join('\n') + '\n';
}

const TEST_FILE = /^tests\/.+\.test\.\w+$/;

async function api(path, token) {
  let last;
  for (const wait of [0, 5000, 15000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
      if (res.ok) return res.json();
      last = new Error(`${path}: ${res.status} ${await res.text()}`);
      if (res.status < 500 && res.status !== 429) break;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Every Checks run on a pull request since `since`, with the checks that failed in each. */
async function collect(repo, token, since) {
  const out = [];
  for (let page = 1; page < 40; page++) {
    const body = await api(`/repos/${repo}/actions/workflows/ci.yml/runs?event=pull_request&per_page=100&page=${page}&created=>=${since}`, token);
    for (const run of body.workflow_runs) {
      const pr = run.pull_requests?.[0]?.number;
      if (!pr || (run.conclusion !== 'success' && run.conclusion !== 'failure')) continue;
      const jobs = (await api(`/repos/${repo}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`, token)).jobs;
      const failed = [];
      const steps = [];
      for (const job of jobs) {
        for (const s of job.steps ?? []) {
          if (/^(Set up job|Complete job|Post )/.test(s.name) || /^Run actions\//.test(s.name)) continue;
          const name = `${job.name.replace(/ \(\d+\/\d+\)$/, '')}: ${s.name}`;
          steps.push(name);
          if (s.conclusion !== 'failure') continue;
          // the unit tests: name the test files, from the annotations vitest leaves on the job
          let files = [];
          if (/^tests\b/.test(job.name)) {
            try {
              const notes = await api(`/repos/${repo}/check-runs/${job.id}/annotations?per_page=100`, token);
              files = [...new Set(notes.map((n) => n.path).filter((p) => TEST_FILE.test(p)))];
            } catch { /* fall back to the step name */ }
          }
          if (files.length) for (const f of files) failed.push(`tests: ${f}`);
          else failed.push(name);
        }
      }
      out.push({ id: run.id, pr, at: run.created_at, conclusion: run.conclusion, failed, steps });
    }
    if (body.workflow_runs.length < 100) break;
  }
  return out;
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
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const t = tally(await collect(repo, token, since));
  if (json) writeFileSync(json, JSON.stringify(t, null, 2));
  process.stdout.write(toMarkdown(t, days));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
