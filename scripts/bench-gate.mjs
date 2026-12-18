// The speed check on pull requests: compares two runs of bench/core.bench.ts (the pull request's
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
 * machines are not all alike. Over 378 speed jobs (2026-12-09 to 2026-12-18) the same code ran up
 * to 2.3 times faster on the fastest kind than on the slowest, so a budget in plain ms either failed
 * whenever a pull request landed on a slow machine (14 of the 16 speed failures in that time, the
 * base branch as slow as the pull request) or let a slowdown of 2.5 to 3 times through on a fast
 * one (the budgets of 2026-11-24 were 1.8 times the slower kind's time). Measured against how fast
 * the base branch runs on the same machine, every measure stays within about 20% of its typical time,
 * on every kind of machine.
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
 * Measures that need more room: "save .pptx" has two speeds (STEP_LIMITS); reading the 43 MB
 * Gaussian log took 1.7 to 1.9 times its typical time on a few machines, the base branch as slow
 * (3 of 378 jobs, 2026-12-09 to 2026-12-11: it reads 43 MB, so it follows memory more than processor).
 */
export const ALLOWANCES = { 'slides (100 slides) / save .pptx': 2.6, 'Gaussian log (43 MB) / read a 43 MB Gaussian log': 2.2 };
/** Under this a measure is instant on any machine: its budget is never lower, and it doesn't count towards the machine factor. */
export const INSTANT_MS = 20;
/** Over a budget by less than this doesn't fail: measures of a few tens of ms jitter by a few ms. */
export const BUDGET_FLOOR_MS = 5;
/**
 * The machine factors the speed jobs of 2026-12-09 to 2026-12-18 saw ran from 0.67 to 1.32. A factor
 * is kept inside this range, so a base branch that got slower everywhere can't stretch every budget
 * without end: past it, the budgets stop following and a slowdown shows.
 */
export const FACTOR_RANGE = [0.6, 1.45];

/**
 * { factor, raw, count }: how much slower than a typical Checks machine this one ran the base
 * branch, the middle of its measures' times over their typical times (the measures of INSTANT_MS or
 * more, so jitter of a few ms doesn't count). The middle one is taken so a measure that crept up on
 * the base branch moves it hardly at all. With fewer than 5 such measures it is 1.
 */
export function machineFactor(base, typical = TYPICAL_MS) {
  const ratios = Object.keys(typical)
    .filter((k) => typical[k] >= INSTANT_MS && Number.isFinite(base[k]) && base[k] > 0)
    .map((k) => base[k] / typical[k])
    .sort((a, b) => a - b);
  if (ratios.length < 5) return { factor: 1, raw: NaN, count: ratios.length };
  const n = ratios.length, raw = n % 2 ? ratios[(n - 1) / 2] : (ratios[n / 2 - 1] + ratios[n / 2]) / 2;
  return { factor: Math.min(FACTOR_RANGE[1], Math.max(FACTOR_RANGE[0], raw)), raw, count: n };
}

/** Each measure's budget in ms on a machine `factor` times slower than a typical one. */
export function budgetsFor(factor, typical = TYPICAL_MS) {
  return Object.fromEntries(Object.entries(typical).map(([k, t]) => [k, Math.max(INSTANT_MS, t * factor * (ALLOWANCES[k] ?? ALLOWANCE))]));
}

const read = (list) => {
  const out = {};
  for (const f of list.split(','))
    for (const file of JSON.parse(fs.readFileSync(f, 'utf8')).files)
      for (const g of file.groups) for (const b of g.benchmarks) {
        const k = `${g.fullName.split(' > ').pop()} / ${b.name}`;
        out[k] = Math.min(out[k] ?? Infinity, b.min);
      }
  return out;
};
/** The measures over their budget (by more than BUDGET_FLOOR_MS): [{ k, now, budget }]. A budget whose measure is missing is reported too. */
export function overBudget(head, budgets) {
  const out = [];
  for (const [k, budget] of Object.entries(budgets)) {
    if (!(k in head)) out.push({ k, now: undefined, budget });
    else if (!(head[k] <= budget + BUDGET_FLOOR_MS)) out.push({ k, now: head[k], budget });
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
console.log(`\nThis machine ran the base branch ${m.factor.toFixed(2)} times as long as a typical Checks machine (the middle of ${m.count} measures; scripts/bench-gate.mjs TYPICAL_MS), so the budgets are scaled by that.${Number.isFinite(m.raw) && m.raw !== m.factor ? ` (It measured ${m.raw.toFixed(2)}, outside the ${FACTOR_RANGE.join(' to ')} it is kept within: a machine unlike the Checks machines, or a base branch that got slower everywhere.)` : ''}${m.count < 5 ? ' (Too few measures of the base branch to tell, so the budgets are not scaled.)' : ''}`);
const over = overBudget(head, budgets);
for (const { k, now, budget } of over)
  console.log(now === undefined
    ? `\n"${k}" has a typical time in scripts/bench-gate.mjs TYPICAL_MS but bench/core.bench.ts no longer measures it. Rename it with the measure.`
    : `\n"${k}" takes ${now.toFixed(0)} ms, over its ${budget.toFixed(0)} ms budget on this machine (${(now / m.factor).toFixed(0)} ms on a typical machine, typical ${TYPICAL_MS[k]} ms; scripts/bench-gate.mjs TYPICAL_MS). Make it faster, or raise its typical time with the reason in the pull request.`);
if (slower) console.log(`\n${slower} measure${slower === 1 ? '' : 's'} more than ${Math.round((LIMIT - 1) * 100)}% slower than the base branch. If that is expected, say why in the pull request.`);
if (slower || over.length) process.exit(1);
console.log('\nNo measure got noticeably slower, and every measure is within its budget.');
}
