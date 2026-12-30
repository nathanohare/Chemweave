// Refreshes tests/setup/test-times.json, the time each test file takes on a Checks machine, which
// tests/setup/timed-sequencer.ts uses to split the files into even parts.
//
//   node scripts/test-times.mjs --run <run id>...  the test jobs of those Checks runs (needs `gh`, signed in);
//                                                with several, the middle time of each file: machines differ up to twofold
//   node scripts/test-times.mjs <report.json>... Vitest JSON reports (`npx vitest run --reporter=json
//                                                --outputFile=report.json`; your computer's times)
//
// Files that no longer exist are dropped; a file the run didn't time keeps its old time.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'tests/setup/test-times.json');

/** Seconds per file from a test job's log: the reporter's "✓ tests/x.test.ts (12 tests) 345ms" lines. */
export function timesFromLog(log) {
  const times = {};
  for (const line of log.replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    const m = /\s(tests\/\S+\.test\.tsx?) \(\d+ tests?[^)]*\)\s+(\d+(?:\.\d+)?)(ms|s)\b/.exec(line);
    if (m) times[m[1]] = Number(m[2]) / (m[3] === 'ms' ? 1000 : 1);
  }
  return times;
}

/** Seconds per file from a Vitest JSON report. */
export function timesFromReport(report, root = ROOT) {
  const times = {};
  for (const r of report.testResults ?? []) {
    if (typeof r.startTime !== 'number' || typeof r.endTime !== 'number') continue;
    times[relative(root, r.name).split('\\').join('/')] = Math.max(0, r.endTime - r.startTime) / 1000;
  }
  return times;
}

/** Each file's middle time (median) over several runs' lists; a file only some runs timed counts those. */
export function middle(lists) {
  const all = new Map();
  for (const list of lists) for (const [f, t] of Object.entries(list)) all.set(f, [...(all.get(f) ?? []), t]);
  return Object.fromEntries([...all].map(([f, ts]) => {
    ts.sort((a, b) => a - b);
    const h = ts.length >> 1;
    return [f, ts.length % 2 ? ts[h] : (ts[h - 1] + ts[h]) / 2];
  }));
}

/** The old list updated with `fresh`, without files that are gone, rounded to a tenth of a second. */
export function merge(old, fresh, exists) {
  const files = {};
  for (const [f, t] of Object.entries({ ...old, ...fresh }).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (exists(f)) files[f] = Math.round(t * 10) / 10;
  }
  return files;
}

function main(args) {
  const fresh = {};
  if (args[0] === '--run') {
    const ids = [...new Set(args.slice(1))]; // a run given twice counts once
    if (!ids.length || !ids.every((id) => /^\d+$/.test(id))) { console.error('Usage: node scripts/test-times.mjs --run <run id>...'); process.exit(1); }
    const repo = process.env.GITHUB_REPOSITORY ?? 'nathanohare/Chemweave';
    const gh = (path) => execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const runs = ids.map((id) => {
      const times = {};
      const jobs = JSON.parse(gh(`repos/${repo}/actions/runs/${id}/jobs?per_page=100`)).jobs;
      for (const job of jobs.filter((j) => /^(tests \(\d+\/\d+\)|growth \(\d+\))$/.test(j.name) && (j.steps ?? []).some((st) => /vitest run/.test(st.name)))) Object.assign(times, timesFromLog(gh(`repos/${repo}/actions/jobs/${job.id}/logs`)));
      if (!Object.keys(times).length) console.warn(`Run ${id}: no test file times found.`);
      return times;
    });
    Object.assign(fresh, middle(runs));
  } else {
    for (const file of args) Object.assign(fresh, timesFromReport(JSON.parse(readFileSync(file, 'utf8'))));
  }
  if (!Object.keys(fresh).length) {
    console.error('No test file times found. Usage: node scripts/test-times.mjs --run <run id>... | <report.json>...');
    process.exit(1);
  }
  const old = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')).files ?? {} : {};
  const files = merge(old, fresh, (f) => existsSync(join(ROOT, f)));
  writeFileSync(OUT, `${JSON.stringify({ about: 'Seconds per test file on a Checks machine, for splitting the tests into even parts (tests/setup/timed-sequencer.ts). Refresh: node scripts/test-times.mjs --run <run id>...', files }, null, 1)}\n`);
  console.log(`${Object.keys(fresh).length} files timed; ${Object.keys(files).length} in ${relative(ROOT, OUT)}.`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('test-times.mjs')) main(process.argv.slice(2));
