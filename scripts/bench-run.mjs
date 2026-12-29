// Run bench/core.bench.ts in the folder this is started from and write its numbers to a file, for
// scripts/bench-gate.mjs: node scripts/bench-run.mjs <out.json> [--allow-failures]. A benchmark that throws fails the
// run; --allow-failures (the base branch's side, which may lack what a new benchmark times) keeps what was timed.
// The speed check starts it in both the
// pull request's folder and the base branch's, which may still have Vitest 4, whose options differ.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve(process.argv[2]);
const major = Number(JSON.parse(readFileSync('node_modules/vitest/package.json', 'utf8')).version.split('.')[0]);
const report = major < 5 ? ['--outputJson', out] : ['--reporter=default', '--reporter=json', `--outputFile.json=${out}`];
rmSync(out, { force: true });
const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'bench', '--run', 'bench/core.bench.ts', ...report], { stdio: ['ignore', 'ignore', 'inherit'] });
// (a run that crashed or was stopped wrote no report, or has no exit status, and fails either way)
process.exit(process.argv.includes('--allow-failures') && run.status !== null && existsSync(out) ? 0 : run.status ?? 1);
