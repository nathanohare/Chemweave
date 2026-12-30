// The speed check on the pull request into main: compares two runs of bench/core.bench.ts (the pull request's
// code and the code it would merge into, timed on the same machine, taking turns) and fails when
// any measure got more than 40% slower (a higher step for measures with two speeds, STEP_LIMITS; two runs of the same code can differ by up to 30%). Each
// measure's fastest run over all the files for a side is compared, which shakes off most of the
// noise of a shared machine; differences under 10 ms are ignored. node scripts/bench-gate.mjs <base.json>[,<base2.json>…] <head.json>[,<head2.json>…]
//
// It also fails when a measure takes longer than its budget at all, whatever the base branch takes
// (standing rule R6): a slowdown that creeps in over many pull requests, each under the 40% step,
// still fails. The budgets follow the machine (machineFactor, budgetsFor). Exported so
// tests/bench-gate.test.ts can check it.
import fs from 'node:fs';
import { isMain } from './is-main.mjs';

const LIMIT = 1.4, FLOOR_MS = 10;

/**
 * Measures that take one of two very different times on the same machine and code, so two runs a side
 * can't shake it off: "save .pptx" of 100 slides alternates between about 320 and 640 ms (seen on
 * pull requests that don't touch PowerPoint: #724, #725, #731, #705, each passing on a re-run). A
 * higher step for those; a real slowdown still fails its budget (budgetsFor).
 */
export const STEP_LIMITS = { 'slides (100 slides) / save .pptx': 2.6 };

/** Whether a measure went more than its allowed step slower than on the base branch. */
export function slowerThanBase(k, was, now) {
  return now > was * (STEP_LIMITS[k] ?? LIMIT) && now - was > FLOOR_MS;
}

/**
 * Each measure's fastest run (ms) on a typical Checks machine: the geometric mean of the base
 * branch's times in the 175 speed jobs of 2026-12-09 to 2026-12-11 (the code that became 0.1.351,
 * on main since 2026-12-11). Every measure has one (tests/bench-gate.test.ts). For a new measure, take the "typical"
 * column of its pull request's speed job (its time divided by that machine's factor).
 *
 * Why the budgets are set from a typical machine and not in plain milliseconds: the Checks
 * machines are not all alike. Over the 378 speed jobs of 2026-12-09 to 2026-12-18 the same code ran
 * up to 2.3 times faster on the fastest kind than on the slowest (one measure; the machine factor
 * ran 0.64 to 1.26), so a budget in plain ms either failed whenever a pull request landed on a slow
 * machine (5 of the 8 failures of this job in that time, and the 6 of the start-up and redraw
 * job's 8 that were budgets, the base branch as slow as the pull request) or let a slowdown of 2.5
 * to 3 times through on a fast one (the budgets of 2026-11-24 were 1.8 times the slower kind's time).
 * Measured against how fast the base branch runs on the same machine, most measures stay within
 * about 20% of their typical time on every kind of machine.
 *
 * The times are for the workloads of bench/core.bench.ts as it is: BENCH_FILE_HASH pins that file
 * (tests/bench-gate.test.ts), so a change to a workload brings a look at its typical time. (Both
 * sides are timed with the pull request's benchmarks, so a heavier workload would otherwise show
 * as a slower machine.)
 */
export const TYPICAL_MS = {
  'drawing (1,000 rings, 6,000 atoms) / save CDXML': 552,
  'drawing (1,000 rings, 6,000 atoms) / open CDXML': 307,
  'drawing (1,000 rings, 6,000 atoms) / crossing gaps for every bond, from scratch': 29.9,
  'sheet (20,000 formulas) / fill 20,000 formulas': 237,
  'sheet (20,000 formulas) / type one value (recalculate what reads it)': 1.9,
  'sheet (20,000 formulas) / save .xlsx': 350,
  'sheet (20,000 formulas) / open .xlsx': 1170,
  'document (60,000 words) / lay out every page': 9.92,
  'document (60,000 words) / save .docx': 17.5,
  'document (60,000 words) / open .docx': 116,
  'SI project (300 compounds) / open': 12.1,
  'SI project (300 compounds) / check every compound': 73.2,
  'SI project (300 compounds) / check every compound, reports not read before': 200,
  'SI project (300 compounds) / compile into a document': 315,
  'chemistry engine (long chains) / formula, masses and 13C count of a 450-atom chain': 172,
  'chemistry engine (long chains) / 13C symmetry classes of a 1,000-atom chain': 245,
  'slides (100 slides) / save .pptx': 257,
  'slides (100 slides) / open .pptx': 410,
  'big drawing (2,000 structures, 14,000 atoms) / save CDXML (2,000 structures)': 1010,
  'big drawing (2,000 structures, 14,000 atoms) / open CDXML (2,000 structures)': 796,
  'big drawing (2,000 structures, 14,000 atoms) / edit: move one atom (2,000 structures)': 0.005,
  'big drawing (2,000 structures, 14,000 atoms) / Clean Up checks every structure (2,000 structures)': 230,
  'big molecule (600 atoms) / save CDXML (600-atom molecule)': 72.7,
  'big molecule (600 atoms) / open CDXML (600-atom molecule)': 25.5,
  'big molecule (600 atoms) / Clean Up (600-atom molecule)': 2.95,
  'Gaussian log (43 MB) / read a 43 MB Gaussian log': 52.6,
};

/** How much slower than its typical time (scaled to the machine) a measure may get: 40%, as the step. */
export const ALLOWANCE = 1.4;
/**
 * Measures that need more room: "save .pptx" has two speeds (STEP_LIMITS; up to 2.1 times its typical
 * time in the 378 jobs); reading the 43 MB Gaussian log took 1.8 to 1.9 times its typical time on a
 * few machines, the base branch as slow (3 jobs, all from 2026-12-09 to 2026-12-11: it reads 43 MB,
 * so it follows memory more than processor).
 *
 * For now (coordinators #1430), a slowdown that came into staging after 0.1.351 is allowed for: saving a
 * .docx got about 25% slower from 2026-12-14. The allowance is 40% over staging's time in #1283's speed
 * job (35.2 ms on a machine of factor 1.21, so 29 ms on a typical one). Its typical time stays that of
 * 0.1.351, so the machine factor isn't moved. Take it out when #1430 is fixed. (The SI checks' allowance
 * was taken out on 2026-12-24, when reports not changed since the last check stopped being read again; reading them
 * the first time is a measure of its own.)
 */
export const ALLOWANCES = {
  'slides (100 slides) / save .pptx': 2.6,
  'Gaussian log (43 MB) / read a 43 MB Gaussian log': 2.2,
  'document (60,000 words) / save .docx': 2.3, // 1.4 × 29 / 17.5
};
/** The hash of bench/core.bench.ts (sha-256, line ends as \n) that TYPICAL_MS is for: see TYPICAL_MS. */
export const BENCH_FILE_HASH = 'fa4961e937802d3b2c35b9a7d14d3010beb6b8f6dbd8021c120cc3ce7552185f';
/** Under this a measure is instant on any machine: its budget is never lower, and it doesn't count towards the machine factor. */
export const INSTANT_MS = 20;
/** Over a budget (above INSTANT_MS) by less than this doesn't fail: measures of a few tens of ms jitter by a few ms. */
export const BUDGET_FLOOR_MS = 5;
/**
 * The machine factors of the 378 speed jobs of 2026-12-09 to 2026-12-18 ran from 0.64 to 1.26. A
 * factor is kept inside this range, so a base branch that got slower everywhere can't stretch every
 * budget without end: past it, the budgets stop following and a slowdown shows.
 */
export const FACTOR_RANGE = [0.6, 1.45];

/**
 * { factor, raw, count }: how much slower than a typical Checks machine this one ran the base
 * branch, read from its measures' times over their typical times (the measures of INSTANT_MS or
 * more, so jitter of a few ms doesn't count). The lower quarter is taken, not the middle: a slowdown
 * that crept in on the base branch moves it only once it is in three measures out of four, so one
 * shared by half the measures (a slower file reader, say) still fails. On the 378 jobs it fails the
 * same jobs the middle did (the real slowdowns), and catches a 1.5 times creep in 11 of the 19
 * measures in 376 of 378 jobs, against 74 for the middle. With fewer than 5 such measures it is 1.
 */
export function machineFactor(base, typical = TYPICAL_MS) {
  const ratios = Object.keys(typical)
    .filter((k) => typical[k] >= INSTANT_MS && Number.isFinite(base[k]) && base[k] > 0)
    .map((k) => base[k] / typical[k])
    .sort((a, b) => a - b);
  if (ratios.length < 5) return { factor: 1, raw: NaN, count: ratios.length };
  const raw = ratios[Math.round((ratios.length - 1) / 4)];
  return { factor: Math.min(FACTOR_RANGE[1], Math.max(FACTOR_RANGE[0], raw)), raw, count: ratios.length };
}

/** Under this much of its time before, a measure (or the machine factor) counts as faster, not as jitter. */
export const FASTER_LIMIT = 0.85;

/**
 * The typical times a pull request's own speed-ups have left too high: [{ k, typical }], with the time
 * to put in TYPICAL_MS for each, or [] (nearly always).
 *
 * The factor tells a fast machine from fast code only while a quarter of the measures or fewer got faster,
 * and one change can speed up more: six of the 20 save or open CDXML. Merged with their typical times
 * left as they were, every later pull request's machine would read as faster than it is, and measures
 * nobody touched would fail the shorter budgets. The base branch alone can't tell that from the other
 * measures having got slower, which must fail, so the factor isn't changed for it. Here it can be told:
 * both sides ran on the same machine, so a factor that drops is the code's doing. The pull request that
 * makes the speed-up is therefore asked for the new typical times (which also holds the code to them).
 *
 * Asked only when the measures that stayed as they were would come near failing (within 15% of their
 * budgets): one that makes everything faster alike only makes the factor smaller, and nothing fails.
 *
 * And only for an uneven speed-up: a machine that ran the pull request's side 15 to 25% faster than the
 * base branch's makes every measure faster alike, with no change in the code. How much faster the machine
 * ran (evenDrift) is taken off before anything is compared.
 */
export function staleTypical(base, head, typical = TYPICAL_MS) {
  const was = machineFactor(base, typical), now = machineFactor(head, typical), drift = evenDrift(base, head, typical);
  // (too few measures on either side to read a factor from: NaN, nothing to compare)
  if (!(now.raw < was.raw * drift * FASTER_LIMIT)) return [];
  // (the factors as measured, not kept inside FACTOR_RANGE: a fast machine's would hide here what a later job on another one meets)
  const before = budgetsFor(was.raw * drift, typical), after = budgetsFor(now.raw, typical);
  const near = (k, budgets) => typical[k] >= INSTANT_MS && head[k] > budgets[k] * FASTER_LIMIT;
  if (!Object.keys(typical).some((k) => near(k, after) && !near(k, before))) return [];
  const machine = was.raw * drift;
  return Object.keys(typical)
    .filter((k) => typical[k] >= INSTANT_MS && head[k] > 0 && head[k] < base[k] * drift * FASTER_LIMIT && head[k] / machine < typical[k] * FASTER_LIMIT)
    .map((k) => ({ k, typical: Number((head[k] / machine).toPrecision(3)) }));
}

/**
 * How much of its time on the base branch a measure the pull request didn't touch took on its side (0.8:
 * the machine ran 20% faster), 1 at most. Read from the upper quarter of the measures' own changes, not
 * the middle, so a pull request that makes more than half of them faster isn't taken for a faster machine.
 */
function evenDrift(base, head, typical) {
  const ratios = Object.keys(typical)
    .filter((k) => typical[k] >= INSTANT_MS && base[k] > 0 && head[k] > 0)
    .map((k) => head[k] / base[k])
    .sort((a, b) => a - b);
  return ratios.length ? Math.min(1, ratios[Math.round((ratios.length - 1) * 0.75)]) : 1;
}

/** Each measure's budget in ms on a machine `factor` times slower than a typical one. */
export function budgetsFor(factor, typical = TYPICAL_MS) {
  return Object.fromEntries(Object.entries(typical).map(([k, t]) => [k, Math.max(INSTANT_MS, t * factor * (ALLOWANCES[k] ?? ALLOWANCE))]));
}

/**
 * Each measure in a benchmark report, as { group, name, min, mean } (ms): Vitest 5's JSON report (a test for each group of
 * core.bench.ts), or Vitest 4's --outputJson, which the branch merged into still writes until it has 5.
 */
export function measures(report) {
  if (report.files) return report.files.flatMap((file) => file.groups.flatMap((g) => g.benchmarks.map((b) => ({ group: g.fullName.split(' > ').pop(), name: b.name, min: b.min, mean: b.mean }))));
  return report.testResults.flatMap((file) => file.assertionResults.flatMap((t) => (t.benchmarks ?? []).flatMap((s) => s.tasks.filter((b) => b.latency).map((b) => ({ group: t.title, name: b.name, min: b.latency.min, mean: b.latency.mean })))));
}

const read = (list) => {
  const out = {};
  for (const f of list.split(','))
    for (const { group, name, min } of measures(JSON.parse(fs.readFileSync(f, 'utf8')))) {
      const k = `${group} / ${name}`;
      out[k] = Math.min(out[k] ?? Infinity, min);
    }
  return out;
};
/** The measures over their budget (by more than BUDGET_FLOOR_MS, for budgets above INSTANT_MS): [{ k, now, budget }]. A budget whose measure is missing is reported too. */
export function overBudget(head, budgets) {
  const out = [];
  for (const [k, budget] of Object.entries(budgets)) {
    if (!(k in head)) out.push({ k, now: undefined, budget });
    else if (!(head[k] <= budget + (budget > INSTANT_MS ? BUDGET_FLOOR_MS : 0))) out.push({ k, now: head[k], budget });
  }
  return out;
}

if (isMain(import.meta.url)) main();

function main() {
const [baseFile, headFile] = process.argv.slice(2);
const base = read(baseFile), head = read(headFile);
const m = machineFactor(base), budgets = budgetsFor(m.factor);
let slower = 0;
console.log(`${'measure'.padEnd(72)} ${'before'.padStart(9)} ${'now'.padStart(9)}  ${'change'.padEnd(13)} ${'budget'.padStart(7)} ${'typical'.padStart(8)}`);
for (const [k, now] of Object.entries(head)) {
  const was = base[k], typ = (now / m.factor).toFixed(1).padStart(8), bud = (k in budgets ? budgets[k].toFixed(0) : '-').padStart(7);
  if (was === undefined) { console.log(`${k.padEnd(72)} ${'new'.padStart(9)} ${now.toFixed(1).padStart(9)}  ${''.padEnd(13)} ${bud} ${typ}`); continue; }
  const bad = slowerThanBase(k, was, now);
  if (bad) slower++;
  const pct = ((now - was) / was) * 100;
  console.log(`${k.padEnd(72)} ${was.toFixed(1).padStart(9)} ${now.toFixed(1).padStart(9)}  ${`${pct > 0 ? '+' : ''}${pct.toFixed(0)}%${bad ? '  SLOWER' : ''}`.padEnd(13)} ${bud} ${typ}`);
}
console.log(`\nThis machine ran the base branch ${m.factor.toFixed(2)} times as long as a typical Checks machine (the lower quarter of ${m.count} measures; scripts/bench-gate.mjs TYPICAL_MS), so the budgets are scaled by that.${Number.isFinite(m.raw) && m.raw !== m.factor ? ` (It measured ${m.raw.toFixed(2)}, outside the ${FACTOR_RANGE.join(' to ')} it is kept within: a machine unlike the Checks machines, or a base branch that got slower everywhere.)` : ''}${m.count < 5 ? ' (Too few measures of the base branch to tell, so the budgets are not scaled.)' : ''}`);
// (a GitHub warning on the job, so a factor the budgets didn't follow is seen without reading the log)
if (m.count < 5) console.log('::warning title=Speed budgets not scaled::Too few measures of the base branch to tell how fast this machine is.');
else if (m.raw !== m.factor) console.log(`::warning title=Machine factor out of range::The base branch ran ${m.raw.toFixed(2)} times as long as a typical Checks machine, outside ${FACTOR_RANGE.join(' to ')}.`);
const over = overBudget(head, budgets);
for (const { k, now, budget } of over)
  console.log(now === undefined
    ? `\n"${k}" has a typical time in scripts/bench-gate.mjs TYPICAL_MS but bench/core.bench.ts no longer measures it. Rename it with the measure.`
    : `\n"${k}" takes ${now.toFixed(0)} ms, over its ${budget.toFixed(0)} ms budget on this machine (${(now / m.factor).toFixed(0)} ms on a typical machine, typical ${TYPICAL_MS[k]} ms; scripts/bench-gate.mjs TYPICAL_MS). Make it faster, or raise its typical time with the reason in the pull request.`);
if (slower) console.log(`\n${slower} measure${slower === 1 ? '' : 's'} more than ${Math.round((LIMIT - 1) * 100)}% slower than the base branch. If that is expected, say why in the pull request.`);
const stale = staleTypical(base, head);
if (stale.length) console.log(`\nThis pull request makes so many measures faster that later ones would take the Checks machines for faster than they are, and fail measures nobody touched. Put the faster times in scripts/bench-gate.mjs TYPICAL_MS here (staleTypical says why):\n${stale.map(({ k, typical }) => `  '${k}': ${typical},`).join('\n')}`);
if (slower || over.length || stale.length) process.exit(1);
console.log('\nNo measure got noticeably slower, and every measure is within its budget.');
}
