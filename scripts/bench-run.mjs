// Run bench/core.bench.ts in the folder this is started from and write its numbers to a file, for
// scripts/bench-gate.mjs: node scripts/bench-run.mjs <out.json>. The speed check starts it in both the
// pull request's folder and the base branch's, which may still have Vitest 4, whose options differ.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const out = resolve(process.argv[2]);
const major = Number(JSON.parse(readFileSync('node_modules/vitest/package.json', 'utf8')).version.split('.')[0]);
const report = major < 5 ? ['--outputJson', out] : ['--reporter=default', '--reporter=json', `--outputFile.json=${out}`];
const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'bench', '--run', 'bench/core.bench.ts', ...report], { stdio: ['ignore', 'ignore', 'inherit'] });
process.exit(run.status ?? 1);
