// The speed check on pull requests: compares two runs of bench/core.bench.ts (the pull request's
// code and the code it would merge into, timed on the same machine, taking turns) and fails when
// any measure got more than 40% slower (a higher step for measures with two speeds, STEP_LIMITS; two runs of the same code can differ by up to 30%). Each
// measure's fastest run over all the files for a side is compared, which shakes off most of the
// noise of a shared machine; differences under 10 ms are ignored. node scripts/bench-gate.mjs <base.json>[,<base2.json>…] <head.json>[,<head2.json>…]
//
// It also fails when a measure in BUDGETS takes longer than its budget at all, whatever the base
// branch takes (standing rule R6): a slowdown that creeps in over many pull requests, each under the
// 40% step, still fails. Exported so tests/bench-gate.test.ts can check it.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const LIMIT = 1.4, FLOOR_MS = 10;

/**
 * Measures that take one of two very different times on the same machine and code, so two runs a side
 * can't shake it off: "save .pptx" of 100 slides alternates between about 320 and 640 ms (seen on
 * pull requests that don't touch PowerPoint: #724, #725, #731, #705, each passing on a re-run). A
 * higher step for those; a real slowdown still fails the budget in BUDGETS.
 */
export const STEP_LIMITS = { 'slides (100 slides) / save .pptx': 2.6 };

/** Whether a measure went more than its allowed step slower than on the base branch. */
export function slowerThanBase(k, was, now) {
  return now > was * (STEP_LIMITS[k] ?? LIMIT) && now - was > FLOOR_MS;
}

/**
 * The most each measure may take (its fastest run, in ms), at the real sizes of bench/core.bench.ts.
 * How they were set (2026-11-24, standing rule R6): about 1.8 times the fastest run of the speed job
 * of #708 (the numbers in the comments), rounded up. The Checks machines are not all alike: that run
 * landed on the slower kind, and the faster kind times the same code 1.2 to 1.8 times faster. So on
 * a slower machine a slowdown of about 80% fails even when it crept in over several pull requests,
 * and on a faster one it takes about 2.5 to 3 times; budgets set from the faster machines would fail
 * every pull request that lands on a slower one. (The first budgets, November 2026, were 3 to 8
 * times.) A slowdown in one pull request is caught on any machine by the 40% step above, which
 * times both sides on the same machine. Every measure has a budget (tests/bench-gate.test.ts).
 * Raise one only with the reason in the pull request; lower one when a speed-up lands.
 */
export const BUDGETS = {
  'drawing (1,000 rings, 6,000 atoms) / save CDXML': 1050, // 580
  'drawing (1,000 rings, 6,000 atoms) / open CDXML': 550, // 291
  'drawing (1,000 rings, 6,000 atoms) / crossing gaps for every bond, from scratch': 60, // 33
  'sheet (20,000 formulas) / fill 20,000 formulas': 450, // 247
  'sheet (20,000 formulas) / type one value (recalculate what reads it)': 20, // 2.2 (the floor: under 20 ms is instant)
  'sheet (20,000 formulas) / save .xlsx': 800, // 431
  'sheet (20,000 formulas) / open .xlsx': 2050, // 1121
  'document (60,000 words) / lay out every page': 25, // 12
  'document (60,000 words) / save .docx': 40, // 19.6
  'document (60,000 words) / open .docx': 250, // 131
  'SI project (300 compounds) / open': 30, // 15.7
  'SI project (300 compounds) / check every compound': 140, // 75
  'SI project (300 compounds) / compile into a document': 750, // 405
  'chemistry engine (long chains) / formula, masses and 13C count of a 450-atom chain': 380, // 208
  'chemistry engine (long chains) / 13C symmetry classes of a 1,000-atom chain': 550, // 294
  'slides (100 slides) / save .pptx': 1150, // 314 to 639 (it takes about 320 or about 640 ms from run to run on the same kind of machine)
  'slides (100 slides) / open .pptx': 900, // 256 on the faster kind (#866, each open parsing with a jsdom window of its own); the other measures there ran 1.3 to 1.9 times faster than in #708, so about 330 to 490 on the slower kind (before #866 it was 1688, every open slowed by the ones before)
  'big drawing (2,000 structures, 14,000 atoms) / save CDXML (2,000 structures)': 1850, // 1007
  'big drawing (2,000 structures, 14,000 atoms) / open CDXML (2,000 structures)': 1350, // 727
  'big drawing (2,000 structures, 14,000 atoms) / edit: move one atom (2,000 structures)': 20, // 0.005 (the floor: under 20 ms is instant)
  'big drawing (2,000 structures, 14,000 atoms) / Clean Up checks every structure (2,000 structures)': 320, // 176
  'big molecule (600 atoms) / save CDXML (600-atom molecule)': 140, // 75
  'big molecule (600 atoms) / open CDXML (600-atom molecule)': 60, // 32
  'big molecule (600 atoms) / Clean Up (600-atom molecule)': 35, // 18
  'Gaussian log (43 MB) / read a 43 MB Gaussian log': 80, // 43.5
};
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
/** The measures over their budget: [{ k, now, budget }]. A budget whose measure is missing is reported too. */
export function overBudget(head, budgets = BUDGETS) {
  const out = [];
  for (const [k, budget] of Object.entries(budgets)) {
    if (!(k in head)) out.push({ k, now: undefined, budget });
    else if (head[k] > budget) out.push({ k, now: head[k], budget });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();

function main() {
const [baseFile, headFile] = process.argv.slice(2);
const base = read(baseFile), head = read(headFile);
let slower = 0;
console.log(`${'measure'.padEnd(72)} ${'before'.padStart(9)} ${'now'.padStart(9)}  change`);
for (const [k, now] of Object.entries(head)) {
  const was = base[k];
  if (was === undefined) { console.log(`${k.padEnd(72)} ${'new'.padStart(9)} ${now.toFixed(1).padStart(9)}`); continue; }
  const bad = slowerThanBase(k, was, now);
  if (bad) slower++;
  const pct = ((now - was) / was) * 100;
  console.log(`${k.padEnd(72)} ${was.toFixed(1).padStart(9)} ${now.toFixed(1).padStart(9)}  ${pct > 0 ? '+' : ''}${pct.toFixed(0)}%${bad ? '  SLOWER' : ''}`);
}
const over = overBudget(head);
for (const { k, now, budget } of over)
  console.log(now === undefined
    ? `\n"${k}" has a budget in scripts/bench-gate.mjs BUDGETS but bench/core.bench.ts no longer measures it. Rename the budget with the measure.`
    : `\n"${k}" takes ${now.toFixed(0)} ms, over its ${budget} ms budget (scripts/bench-gate.mjs BUDGETS). Make it faster, or raise the budget with the reason in the pull request.`);
if (slower) console.log(`\n${slower} measure${slower === 1 ? '' : 's'} more than ${Math.round((LIMIT - 1) * 100)}% slower than the base branch. If that is expected, say why in the pull request.`);
if (slower || over.length) process.exit(1);
console.log('\nNo measure got noticeably slower, and every measure is within its budget.');
}
